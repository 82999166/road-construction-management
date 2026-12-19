#!/usr/bin/env bash
set -euo pipefail

# 用法：REMOTE_HOST=... SSH_KEY_PATH=... scripts/publish-self-host-release.sh <发布包> <摘要文件> <发布标签>
# 兼容旧路径：未提供 SSH_KEY_PATH 时，可通过 SSHPASS 以密码认证。
# 凭据仅经进程环境传递；本脚本不打印、写入或提交任何凭据。

package_path="${1:?缺少发布包路径}"
checksum_path="${2:?缺少摘要文件路径}"
release_tag="${3:?缺少发布标签}"
remote_host="${REMOTE_HOST:?缺少正式服务器地址}"
ssh_key_path="${SSH_KEY_PATH:-}"
app_root="${APP_ROOT:-/opt/yx-cloud-management/app}"
service_name="${SERVICE_NAME:-yx-cloud-management.service}"
health_url="${HEALTH_URL:-http://127.0.0.1:18080/api/health}"

[[ -f "$package_path" && -f "$checksum_path" ]]
expected_checksum="$(awk '{print $1}' "$checksum_path")"
package_name="$(basename "$package_path")"

ssh_options=(
  -o ConnectTimeout=12
  -o StrictHostKeyChecking=accept-new
)

if [[ -n "$ssh_key_path" ]]; then
  [[ -f "$ssh_key_path" && -r "$ssh_key_path" ]] || { printf '部署 SSH 私钥不可读\n' >&2; exit 2; }
else
  : "${SSHPASS:?缺少受控 SSH 凭据或 SSH_KEY_PATH}"
fi

run_remote_ssh() {
  if [[ -n "$ssh_key_path" ]]; then
    # 正式服务器策略要求已分配伪终端的 SSH 会话；密钥认证同样保持此约束。
    ssh -tt "${ssh_options[@]}" \
      -i "$ssh_key_path" \
      -o BatchMode=yes \
      -o PreferredAuthentications=publickey \
      -o PasswordAuthentication=no \
      -o KbdInteractiveAuthentication=no \
      "$remote_host" "$@"
  else
    # 密码模式使用无 TTY 标准输入传输，避免远端交互终端回显污染 Base64 数据。
    SSHPASS="$SSHPASS" sshpass -e ssh "${ssh_options[@]}" \
      -o PreferredAuthentications=password,keyboard-interactive \
      -o PubkeyAuthentication=no \
      "$remote_host" "$@"
  fi
}

run_remote_ssh "mkdir -p '$app_root/incoming' '$app_root/releases'"

# 正式服务器仅接受分配交互终端的 SSH 命令，且关闭 SFTP/legacy SCP。
# 伪终端不直接传输二进制文件：本地无换行 Base64 编码，远端解码至 incoming，
# 再由远端脚本对收到的归档执行 SHA-256 校验，绝不直接覆盖 current。
upload_via_ssh() {
  local source_path="$1"
  local remote_path="$2"
  local upload_sentinel="__YX_RELEASE_UPLOAD_END__"
  local upload_command="temp_upload=\$(mktemp); cleanup_upload() { rm -f \"\$temp_upload\"; }; trap cleanup_upload EXIT; while IFS= read -r upload_line; do [ \"\$upload_line\" = \"$upload_sentinel\" ] && break; printf '%s\\n' \"\$upload_line\" >> \"\$temp_upload\"; done; base64 -d \"\$temp_upload\" > '$remote_path'"
  if [[ -n "$ssh_key_path" ]]; then
    # 伪终端不会以stdin EOF结束远端读取，故显式写入结束标记；保留安全换行避免大包单行截断。
    base64 "$source_path" | {
      cat
      printf '%s\n' "$upload_sentinel"
    } | run_remote_ssh "stty -echo; $upload_command; stty echo"
  else
    base64 -w 0 "$source_path" | {
      cat
      printf '\n%s\n' "$upload_sentinel"
    } | run_remote_ssh "$upload_command"
  fi
}

upload_via_ssh "$package_path" "$app_root/incoming/$package_name"
upload_via_ssh "$checksum_path" "$app_root/incoming/${package_name}.sha256"

run_remote_ssh \
  "APP_ROOT='$app_root' SERVICE_NAME='$service_name' HEALTH_URL='$health_url' RELEASE_TAG='$release_tag' EXPECTED_CHECKSUM='$expected_checksum' PACKAGE_NAME='$package_name' bash -s" <<'REMOTE_SCRIPT'
set -euo pipefail

package_path="$APP_ROOT/incoming/$PACKAGE_NAME"
new_release="$APP_ROOT/releases/$RELEASE_TAG"
staging_release="$APP_ROOT/releases/.${RELEASE_TAG}.staging"
old_release="$(readlink -f "$APP_ROOT/current")"
activated=0

rollback() {
  if [[ "$activated" == "1" ]]; then
    ln -sfn "$old_release" "$APP_ROOT/current.next"
    mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
    systemctl restart "$SERVICE_NAME" || true
  fi
}
trap rollback ERR

[[ "$(sha256sum "$package_path" | awk '{print $1}')" == "$EXPECTED_CHECKSUM" ]]
rm -rf "$staging_release" "$new_release"
mkdir -p "$staging_release"
tar -xzf "$package_path" -C "$staging_release"
[[ -f "$staging_release/dist/index.cjs" ]]
[[ -f "$staging_release/package.json" ]]
[[ -f "$staging_release/pnpm-lock.yaml" ]]
# 归档可能保留构建机的属主/权限；正式服务以 yxapp 运行，发布目录必须可遍历且不可写。
chown -R root:root "$staging_release"
find "$staging_release" -type d -exec chmod 755 {} +
find "$staging_release" -type f -exec chmod 644 {} +
mv "$staging_release" "$new_release"
# 完整备份运行时和 unit 模板随发布版本更新；严禁复制 backup.env、MySQL defaults、历史转储或状态清单。
if [[ -f "$new_release/dist/scripts/self-host-db-backup.mjs" && -f "$new_release/dist/scripts/verify-self-host-db-backup.mjs" ]]; then
  install -d -o root -g root -m 0755 /usr/local/lib/yx-cloud-management/backup
  install -o root -g root -m 0644 "$new_release/dist/scripts/self-host-db-backup.mjs" /usr/local/lib/yx-cloud-management/backup/self-host-db-backup.mjs
  install -o root -g root -m 0644 "$new_release/dist/scripts/verify-self-host-db-backup.mjs" /usr/local/lib/yx-cloud-management/backup/verify-self-host-db-backup.mjs
fi
if [[ -f "$new_release/dist/deploy/yx-db-backup.service" && -f "$new_release/dist/deploy/yx-db-backup.timer" ]]; then
  install -o root -g root -m 0644 "$new_release/dist/deploy/yx-db-backup.service" /etc/systemd/system/yx-db-backup.service
  install -o root -g root -m 0644 "$new_release/dist/deploy/yx-db-backup.timer" /etc/systemd/system/yx-db-backup.timer
  systemctl daemon-reload
  systemctl enable yx-db-backup.timer
fi
if [[ -f "$new_release/dist/deploy/50-yx-db-backup.rules" ]]; then
  [[ -x /usr/bin/pkaction ]] || { printf '完整备份启动授权组件尚未安装\n' >&2; exit 1; }
  install -d -o root -g root -m 0755 /etc/polkit-1/rules.d
  install -o root -g root -m 0644 "$new_release/dist/deploy/50-yx-db-backup.rules" /etc/polkit-1/rules.d/50-yx-db-backup.rules
  systemctl start polkit.service
fi
ln -sfn "$new_release" "$APP_ROOT/current.next"
mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
activated=1
systemctl restart "$SERVICE_NAME"

healthy=0
for _ in $(seq 1 18); do
  if systemctl is-active --quiet "$SERVICE_NAME" \
    && [[ "$(readlink -f "$APP_ROOT/current")" == "$new_release" ]] \
    && curl -fsS --max-time 4 "$HEALTH_URL" | grep -q '"ok":true'; then
    healthy=$((healthy + 1))
  else
    healthy=0
  fi
  if [[ "$healthy" -ge 3 ]]; then
    trap - ERR
    printf 'PUBLISHED:%s\n' "$RELEASE_TAG"
    exit 0
  fi
  sleep 5
done

printf 'HEALTHCHECK_FAILED\n' >&2
exit 1
REMOTE_SCRIPT

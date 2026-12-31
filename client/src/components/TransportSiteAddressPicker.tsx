import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import {
  CheckCircle2,
  LocateFixed,
  MapPin,
  Search,
  Sparkles,
  X,
} from "lucide-react";

export type PickedSiteCoordinates = {
  latitude: number;
  longitude: number;
};

type TMapLatLngInstance = {
  getLat: () => number;
  getLng: () => number;
};

type TMapClickEvent = {
  latLng?: TMapLatLngInstance;
};

type TMapMapInstance = {
  setCenter: (latLng: unknown) => void;
  setZoom: (zoom: number) => void;
  on: (eventName: string, handler: (event: TMapClickEvent) => void) => void;
  destroy?: () => void;
};

type TMapMultiMarkerInstance = {
  setGeometries: (
    geometries: Array<{ id: string; styleId: string; position: unknown }>
  ) => void;
  setMap: (map: TMapMapInstance | null) => void;
};

type TMapNamespace = {
  LatLng: new (lat: number, lng: number) => TMapLatLngInstance;
  Map: new (
    container: HTMLElement,
    options: { center: unknown; zoom: number }
  ) => TMapMapInstance;
  MarkerStyle: new (options: {
    width: number;
    height: number;
    anchor: { x: number; y: number };
    src: string;
  }) => unknown;
  MultiMarker: new (options: {
    map: TMapMapInstance;
    styles: Record<string, unknown>;
    geometries: Array<{ id: string; styleId: string; position: unknown }>;
  }) => TMapMultiMarkerInstance;
};

declare global {
  interface Window {
    _TMapSecurityConfig?: {
      serviceHost: string;
    };
    TMap?: TMapNamespace;
  }
}

const DEFAULT_CHINA_CENTER = { latitude: 28.1987, longitude: 115.7892 };

const INLINE_PIN_SVG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40"><path d="M16 1C8.27 1 2 7.27 2 15c0 10.2 14 23.8 14 23.8S30 25.2 30 15C30 7.27 23.73 1 16 1z" fill="#1f6f64" stroke="#ffffff" stroke-width="2"/><circle cx="16" cy="15" r="5.5" fill="#ffffff"/></svg>'
  );

let tencentMapSdkPromise: Promise<TMapNamespace> | null = null;

function loadTencentMapGlSdk(): Promise<TMapNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("当前环境不支持地图加载"));
  }
  if (window.TMap) {
    return Promise.resolve(window.TMap);
  }
  if (tencentMapSdkPromise) {
    return tencentMapSdkPromise;
  }
  // 必须在引入腾讯地图 GL JS 之前配置 _TMapSecurityConfig，且 URL 不携带任何前端 key 参数。
  if (!window._TMapSecurityConfig?.serviceHost) {
    window._TMapSecurityConfig = {
      serviceHost: `${window.location.origin}/_TMapService`,
    };
  }
  tencentMapSdkPromise = new Promise<TMapNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://map.qq.com/api/gljs?v=1.exp";
    script.async = true;
    script.onload = () => {
      if (window.TMap) {
        resolve(window.TMap);
      } else {
        tencentMapSdkPromise = null;
        reject(new Error("腾讯地图组件未完成初始化"));
      }
    };
    script.onerror = () => {
      tencentMapSdkPromise = null;
      script.remove();
      reject(new Error("地图脚本加载失败，请检查网络连接"));
    };
    document.head.appendChild(script);
  });
  return tencentMapSdkPromise;
}

export function TransportSiteAddressPicker({
  siteType,
  address,
  coordinates,
  required = false,
  disabled = false,
  placeholder,
  onChange,
}: {
  siteType: "load" | "unload";
  address: string;
  coordinates: PickedSiteCoordinates | null;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onChange: (next: {
    address: string;
    coordinates: PickedSiteCoordinates | null;
  }) => void;
}) {
  const siteTypeLabel = siteType === "load" ? "装土点" : "弃土/卸土点";
  const [pickerOpen, setPickerOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [submittedKeyword, setSubmittedKeyword] = useState("");
  const [modalAddress, setModalAddress] = useState("");
  const [modalCoords, setModalCoords] = useState<PickedSiteCoordinates | null>(
    null
  );
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);
  const [mapMounting, setMapMounting] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<TMapMapInstance | null>(null);
  const markerLayerRef = useRef<TMapMultiMarkerInstance | null>(null);

  const mapStatus = trpc.location.mapPickerStatus.useQuery(undefined, {
    enabled: pickerOpen,
    retry: false,
  });

  const placeSuggestions = trpc.location.searchPlaces.useQuery(
    { keyword: submittedKeyword },
    {
      enabled: pickerOpen && submittedKeyword.trim().length >= 1,
      retry: false,
    }
  );

  const reverseGeocode = trpc.location.reverseGeocode.useMutation();
  const locateAddress = trpc.location.locateAddressForPicker.useMutation();

  const placeMarkerOnMap = (
    point: PickedSiteCoordinates,
    recenter = true
  ) => {
    const TMap = window.TMap;
    const map = mapInstanceRef.current;
    const marker = markerLayerRef.current;
    if (!TMap || !map || !marker) return;
    const latLng = new TMap.LatLng(point.latitude, point.longitude);
    marker.setGeometries([
      {
        id: "selected-site-pin",
        styleId: "selected",
        position: latLng,
      },
    ]);
    if (recenter) {
      map.setCenter(latLng);
      map.setZoom(16);
    }
  };

  const selectPointAndResolve = async (
    point: PickedSiteCoordinates,
    recenter = true
  ) => {
    setModalCoords(point);
    placeMarkerOnMap(point, recenter);
    try {
      const result = await reverseGeocode.mutateAsync({
        latitude: point.latitude,
        longitude: point.longitude,
      });
      setModalAddress(result.address);
    } catch (error) {
      setStatusMessage(
        getUserFacingErrorMessage(
          error,
          "已选定地图位置，但暂未反查出文字地址，请手工补充详细地址"
        )
      );
    }
  };

  useEffect(() => {
    if (!pickerOpen || !mapStatus.data?.interactiveMapReady) return;
    let cancelled = false;
    setMapLoadError(null);
    setMapMounting(true);

    const mountMap = async () => {
      try {
        const TMap = await loadTencentMapGlSdk();
        if (cancelled || !mapContainerRef.current) return;

        let initialPoint = coordinates ?? DEFAULT_CHINA_CENTER;
        if (!coordinates && address.trim().length >= 2) {
          const located = await locateAddress.mutateAsync({
            address: address.trim(),
          });
          if (located.point && !cancelled) {
            initialPoint = {
              latitude: located.point.lat,
              longitude: located.point.lng,
            };
            setModalCoords(initialPoint);
          }
        }

        if (cancelled || !mapContainerRef.current) return;
        mapContainerRef.current.innerHTML = "";
        const centerLatLng = new TMap.LatLng(
          initialPoint.latitude,
          initialPoint.longitude
        );
        const map = new TMap.Map(mapContainerRef.current, {
          center: centerLatLng,
          zoom: coordinates ? 16 : 12,
        });
        const marker = new TMap.MultiMarker({
          map,
          styles: {
            selected: new TMap.MarkerStyle({
              width: 32,
              height: 40,
              anchor: { x: 16, y: 40 },
              src: INLINE_PIN_SVG,
            }),
          },
          geometries: coordinates
            ? [
                {
                  id: "selected-site-pin",
                  styleId: "selected",
                  position: centerLatLng,
                },
              ]
            : [],
        });

        map.on("click", event => {
          const lat = event.latLng?.getLat();
          const lng = event.latLng?.getLng();
          if (
            typeof lat === "number" &&
            Number.isFinite(lat) &&
            typeof lng === "number" &&
            Number.isFinite(lng)
          ) {
            void selectPointAndResolve({ latitude: lat, longitude: lng }, false);
          }
        });

        mapInstanceRef.current = map;
        markerLayerRef.current = marker;
      } catch (error) {
        if (!cancelled) {
          setMapLoadError(
            error instanceof Error
              ? error.message
              : "交互地图加载未完成，可先搜索地址或手工输入"
          );
        }
      } finally {
        if (!cancelled) {
          setMapMounting(false);
        }
      }
    };

    void mountMap();
    return () => {
      cancelled = true;
      markerLayerRef.current?.setMap(null);
      markerLayerRef.current = null;
      mapInstanceRef.current?.destroy?.();
      mapInstanceRef.current = null;
    };
  }, [pickerOpen, mapStatus.data?.interactiveMapReady]);

  const requestBrowserCurrentLocation = (insideModal: boolean) => {
    if (!("geolocation" in navigator)) {
      setStatusMessage("当前浏览器不支持定位，请使用地图选点或直接输入详细地址");
      return;
    }
    setStatusMessage("正在获取当前定位…");
    navigator.geolocation.getCurrentPosition(
      async position => {
        const point: PickedSiteCoordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        if (insideModal) {
          setStatusMessage("");
          await selectPointAndResolve(point, true);
          return;
        }
        try {
          setStatusMessage("正在解析当前位置的中文详细地址…");
          const resolved = await reverseGeocode.mutateAsync(point);
          onChange({
            address: resolved.address,
            coordinates: point,
          });
          setStatusMessage(
            "已根据当前定位填入中文详细地址；可继续在地址末尾补充道路、桩号或场地名称"
          );
        } catch (error) {
          onChange({
            address,
            coordinates: point,
          });
          setStatusMessage(
            getUserFacingErrorMessage(
              error,
              "已获取当前定位围栏点，请继续手工输入中文详细地址"
            )
          );
        }
      },
      error => {
        const reason =
          error.code === error.PERMISSION_DENIED
            ? "定位权限未授权，请在浏览器站点设置中允许定位，或使用地图选点/手工输入地址"
            : error.code === error.TIMEOUT
              ? "定位超时，请移至开阔处重试，或使用地图选点/手工输入地址"
              : "暂时无法获取当前位置，请使用地图选点或手工输入地址";
        setStatusMessage(reason);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 }
    );
  };

  const openMapPicker = () => {
    setStatusMessage("");
    setModalAddress(address);
    setModalCoords(coordinates);
    setSearchKeyword(address.trim().slice(0, 30));
    setSubmittedKeyword(address.trim().slice(0, 30));
    setPickerOpen(true);
  };

  const confirmModalSelection = () => {
    const trimmed = modalAddress.trim();
    if (!trimmed) {
      setStatusMessage("请在地图上点击选点、选择搜索结果或输入中文详细地址");
      return;
    }
    onChange({
      address: trimmed,
      coordinates: modalCoords,
    });
    setStatusMessage(
      modalCoords
        ? "已选用地图定位地址；如需补充道路桩号或场地名称（如“四号弃土点”），可直接在输入框内继续完善"
        : "已回填所选中文详细地址"
    );
    setPickerOpen(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>
          中文详细地址{" "}
          {required ? <span className="text-[#b4532b]">*</span> : null}
        </Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            className="h-8 border-[#2d6f67] bg-[#f2fbf9] text-xs font-medium text-[#1f5c54] hover:bg-[#e3f5f1]"
            onClick={openMapPicker}
          >
            <MapPin className="mr-1 h-3.5 w-3.5" />
            地图选点
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || reverseGeocode.isPending}
            className="h-8 border-[#3d776f] text-xs text-[#235d55]"
            onClick={() => requestBrowserCurrentLocation(false)}
          >
            <LocateFixed className="mr-1 h-3.5 w-3.5" />
            {reverseGeocode.isPending ? "定位中…" : "自动获取定位"}
          </Button>
        </div>
      </div>

      <Input
        disabled={disabled}
        value={address}
        placeholder={
          placeholder ?? "可点击上方“地图选点”选择，或直接输入省市区县 + 道路/桩号 + 场地名称"
        }
        onChange={event => {
          const nextAddress = event.target.value;
          onChange({
            address: nextAddress,
            // 清空地址时同步清除选点；在选点地址基础上补充桩号/场地名称时保留选点围栏定位。
            coordinates: nextAddress.trim() ? coordinates : null,
          });
        }}
      />

      {coordinates ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#b9d9d2] bg-[#f0faf7] px-3 py-2 text-xs leading-5 text-[#1f5c54]">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2d6f67]" />
            已关联地图定位点（可在上方地址末尾继续补充桩号或场地名称，保存时直接使用该定位计算围栏）
          </span>
          <button
            type="button"
            disabled={disabled}
            className="inline-flex items-center gap-1 text-[#5a766f] underline-offset-2 hover:text-slate-900 hover:underline"
            onClick={() => {
              onChange({ address, coordinates: null });
              setStatusMessage("已切换为仅按输入文字解析地址");
            }}
          >
            <X className="h-3 w-3" />
            改为仅文字解析
          </button>
        </div>
      ) : (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
          支持<strong>地图选点</strong>、<strong>自动获取定位</strong>或<strong>直接输入地址</strong>。建议先通过“地图选点”定位到{siteTypeLabel}入口，再补充道路/桩号与场地名称。
        </p>
      )}

      {statusMessage ? (
        <p className="text-xs leading-5 text-[#245e56]">{statusMessage}</p>
      ) : null}

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>地图选择{siteTypeLabel}详细地址</DialogTitle>
            <DialogDescription>
              可搜索关键词查找地点，或直接在地图上点击{siteTypeLabel}所在位置自动带出中文详细地址；确认后仍可补充桩号或场地名称。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Input
                  value={searchKeyword}
                  placeholder="输入省市区县、乡镇、道路或地标搜索（如：江西省丰城市曲江镇）"
                  onChange={event => setSearchKeyword(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      setSubmittedKeyword(searchKeyword.trim());
                    }
                  }}
                />
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0 border-[#2d6f67] text-[#1f5c54]"
                  onClick={() => setSubmittedKeyword(searchKeyword.trim())}
                >
                  <Search className="mr-1 h-4 w-4" />
                  搜索地点
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => requestBrowserCurrentLocation(true)}
                >
                  <LocateFixed className="mr-1 h-4 w-4" />
                  当前位置
                </Button>
              </div>
            </div>

            {placeSuggestions.data && placeSuggestions.data.length > 0 ? (
              <div className="max-h-40 divide-y overflow-y-auto rounded-xl border bg-slate-50/80">
                {placeSuggestions.data.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#e9f7f4]"
                    onClick={() => {
                      const picked: PickedSiteCoordinates = {
                        latitude: item.latitude,
                        longitude: item.longitude,
                      };
                      setModalCoords(picked);
                      setModalAddress(item.address);
                      placeMarkerOnMap(picked, true);
                    }}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{item.title}</p>
                      <p className="mt-0.5 truncate text-slate-600">
                        {item.address}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[11px] font-medium text-[#1f5c54] shadow-xs">
                      选用
                    </span>
                  </button>
                ))}
              </div>
            ) : submittedKeyword && !placeSuggestions.isFetching ? (
              <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-slate-500">
                未找到匹配的候选地点，可尝试输入所属市县镇名称（如“丰城市”），再在地图上点击具体工点位置。
              </p>
            ) : null}

            {mapStatus.isLoading ? (
              <div className="flex h-[320px] items-center justify-center rounded-xl border bg-slate-50 text-xs text-slate-500">
                正在检查地图服务状态…
              </div>
            ) : mapStatus.data?.interactiveMapReady ? (
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                <div
                  ref={mapContainerRef}
                  style={{ height: "340px", width: "100%" }}
                />
                {mapMounting ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/75 text-xs text-slate-600">
                    正在加载腾讯地图选点画布…
                  </div>
                ) : null}
                {mapLoadError ? (
                  <div className="absolute inset-x-3 bottom-3 rounded-lg border border-amber-200 bg-amber-50/95 px-3 py-2 text-xs text-amber-900">
                    {mapLoadError}（仍可通过上方关键词搜索候选地点或直接输入详细地址）
                  </div>
                ) : (
                  <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs">
                    点击地图任意位置即可放置定位针并自动获取中文地址
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-6 text-amber-950">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Sparkles className="h-4 w-4 text-amber-700" />
                  交互式地图底图待启用（支持继续定位或直接输入地址）
                </p>
                <p className="mt-1 text-amber-900">
                  为保障商用密钥安全，交互地图采用腾讯位置服务服务端代理模式，不在前端内置公共密钥。超级管理员可在
                  <strong>「后台管理 → 系统设置 → 第三方服务集成 → 地图选点与地址解析」</strong>
                  填入在腾讯位置服务开放平台（lbs.qq.com）申请的 Key（勾选 WebServiceAPI 与 JavaScriptAPI），保存后即可开启可视化点击选点与地名联想。
                </p>
              </div>
            )}

            <div>
              <Label className="text-xs font-medium text-slate-700">
                已选中文详细地址（可继续补充桩号或场地名称）
              </Label>
              <Input
                className="mt-1"
                value={modalAddress}
                placeholder="例如：江西省宜春市丰城市曲江镇X042四号弃土点"
                onChange={event => setModalAddress(event.target.value)}
              />
              {reverseGeocode.isPending ? (
                <p className="mt-1 text-xs text-[#245e56]">
                  正在根据所点击的地图位置反查中文详细地址…
                </p>
              ) : modalCoords ? (
                <p className="mt-1 text-xs text-[#245e56]">
                  已记录地图选点围栏位置，确认后将回填至{siteTypeLabel}详细地址。
                </p>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPickerOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              className="bg-[#2d6f67] text-white hover:bg-[#245a54]"
              onClick={confirmModalSelection}
            >
              确认使用该地址
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

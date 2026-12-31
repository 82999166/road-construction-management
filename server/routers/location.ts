import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  makeRequest,
  type GeocodingResult,
  type PlacesSearchResult,
} from "../_core/map";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getPublishedTencentMapConfiguration,
  tencentGeocodeAddress,
  tencentReverseGeocode,
  tencentSearchPlaceSuggestions,
} from "../services/tencentMapService";

/** 原始经纬度只在本请求中用于反查中文地址，响应不包含坐标，避免业务页面二次展示。 */
export const locationRouter = router({
  reverseGeocode: protectedProcedure
    .input(z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }))
    .mutation(async ({ input }) => {
      try {
        const tencentConfig = await getPublishedTencentMapConfiguration();
        if (tencentConfig?.apiKey) {
          const resolved = await tencentReverseGeocode(input.latitude, input.longitude);
          return { address: resolved.address };
        }
        const result = await makeRequest<GeocodingResult>("/maps/api/geocode/json", { latlng: `${input.latitude},${input.longitude}`, language: "zh-CN", region: "cn" });
        const first = result.results?.[0];
        if (result.status !== "OK" || !first?.formatted_address) throw new Error(result.status || "ZERO_RESULTS");
        return { address: first.formatted_address };
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "暂未能解析为中文详细地址，请检查网络或稍后重试" });
      }
    }),

  /** 返回当前服务端是否已配置合规交互地图（腾讯位置服务 Key 代理模式）。 */
  mapPickerStatus: protectedProcedure.query(async () => {
    const config = await getPublishedTencentMapConfiguration();
    return {
      interactiveMapReady: Boolean(config?.apiKey),
    };
  }),

  /** 关键词搜索候选中文地点，供装土点/卸土点选地址与地图跳转定位使用。 */
  searchPlaces: protectedProcedure
    .input(
      z.object({
        keyword: z.string().trim().min(1).max(100),
        region: z.string().trim().max(50).optional(),
      })
    )
    .query(async ({ input }) => {
      try {
        const tencentConfig = await getPublishedTencentMapConfiguration();
        if (tencentConfig?.apiKey) {
          return await tencentSearchPlaceSuggestions(input.keyword, input.region);
        }
        const queryText = input.region
          ? `${input.region} ${input.keyword}`
          : input.keyword;
        const fallback = await makeRequest<PlacesSearchResult>(
          "/maps/api/place/textsearch/json",
          { query: queryText, language: "zh-CN", region: "cn" }
        );
        if (fallback.status !== "OK" || !Array.isArray(fallback.results)) {
          return [];
        }
        return fallback.results
          .filter(
            item =>
              item?.geometry?.location &&
              Number.isFinite(item.geometry.location.lat) &&
              Number.isFinite(item.geometry.location.lng)
          )
          .slice(0, 10)
          .map(item => ({
            id: item.place_id,
            title: item.name || item.formatted_address,
            address:
              item.name && !item.formatted_address.includes(item.name)
                ? `${item.formatted_address}${item.name}`
                : item.formatted_address,
            province: "",
            city: "",
            district: "",
            latitude: item.geometry.location.lat,
            longitude: item.geometry.location.lng,
          }));
      } catch {
        return [];
      }
    }),

  /** 仅供地图选点组件将已输入地址定位到地图中心；业务台账不直接展示坐标。 */
  locateAddressForPicker: protectedProcedure
    .input(z.object({ address: z.string().trim().min(2).max(500) }))
    .mutation(async ({ input }) => {
      try {
        const tencentConfig = await getPublishedTencentMapConfiguration();
        if (tencentConfig?.apiKey) {
          const located = await tencentGeocodeAddress(input.address);
          return {
            point: { lat: located.latitude, lng: located.longitude },
            resolvedAddress: located.address,
          };
        }
        const fallback = await makeRequest<GeocodingResult>(
          "/maps/api/geocode/json",
          { address: input.address, language: "zh-CN", region: "cn" }
        );
        const first = fallback.results?.[0];
        if (fallback.status !== "OK" || !first?.geometry?.location) {
          return { point: null, resolvedAddress: null };
        }
        return {
          point: {
            lat: first.geometry.location.lat,
            lng: first.geometry.location.lng,
          },
          resolvedAddress: first.formatted_address,
        };
      } catch {
        return { point: null, resolvedAddress: null };
      }
    }),
});

import { HERO_MEDIA, type HeroMediaAsset } from "@/constants/hero-media";
import type { SignupFormPlace } from "@/db/schema";
import { PAGE_OG_IMAGE_PATHS } from "@/lib/seo";

/**
 * What a form borrows from the page it belongs to: that page's hero photo as the
 * background, its link preview picture, and the way back to it.
 */
export type SignupBinding = {
  backPath: string;
  heroAsset: HeroMediaAsset | null;
  ogImagePath: string | undefined;
};

const bind = (
  pageKey: string,
  heroAsset: HeroMediaAsset,
  backPath: string,
): SignupBinding => ({
  backPath,
  heroAsset,
  ogImagePath: PAGE_OG_IMAGE_PATHS[pageKey],
});

export const resolveSignupBinding = ({
  place,
  productCode,
}: {
  place: SignupFormPlace | null;
  productCode: string | null;
}): SignupBinding => {
  if (place) return bind("offline", HERO_MEDIA.offline, "/offline");
  if (productCode === "online-group-anna-strok") {
    return bind("onlineGroup", HERO_MEDIA.online, "/online/group");
  }
  if (productCode === "inspiration-hub") {
    return bind("inspirationHub", HERO_MEDIA.inspirationHub, "/online/inspiration-hub");
  }
  if (productCode === "first-touch") {
    return bind("firstTouch", HERO_MEDIA.firstTouch, "/online/first-touch");
  }
  if (productCode?.startsWith("choreo-")) {
    return bind("choreo", HERO_MEDIA.choreo, "/online/choreo");
  }
  return { backPath: "/", heroAsset: null, ogImagePath: PAGE_OG_IMAGE_PATHS.home };
};

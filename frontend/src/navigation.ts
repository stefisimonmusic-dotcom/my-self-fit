import { Platform } from "react-native";

export const usesNativeTabs = Platform.OS === "ios" && parseInt(String(Platform.Version), 10) >= 26;

export const IMAGES = {
  hero: "https://images.unsplash.com/photo-1656828561601-3981f28438c1?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200",
  gym: "https://images.pexels.com/photos/4753890/pexels-photo-4753890.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  academy: "https://images.unsplash.com/photo-1787089573640-dc0c444c49e0?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200",
  mats: "https://images.unsplash.com/photo-1763004871583-4183d64096b1?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200",
};

/** Where to go after sign-in / email verification (set by the trial and join links). */
export const REDIRECT_KEY = "post_auth_redirect";

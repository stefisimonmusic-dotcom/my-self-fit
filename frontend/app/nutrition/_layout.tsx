import { Stack } from "expo-router";

import { ProGate } from "@/src/components/ProGate";
import { useTheme } from "@/src/theme";

export default function NutritionLayout() {
  const { colors } = useTheme();
  return (
    <ProGate header="Nutrition" title="Nutrition is part of SELF Pro" message="Get personalised calorie and macro targets, a food diary, recipes, meal plans and nutrition analytics.">
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />
    </ProGate>
  );
}

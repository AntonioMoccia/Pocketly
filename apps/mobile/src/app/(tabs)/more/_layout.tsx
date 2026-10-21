import { Stack } from "expo-router";
import { useStackOptions } from "@/components/stack";

export default function MoreLayout() {
  return <Stack screenOptions={useStackOptions()} />;
}

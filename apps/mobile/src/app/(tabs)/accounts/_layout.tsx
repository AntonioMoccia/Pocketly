import { Stack } from "expo-router";
import { useStackOptions } from "@/components/stack";

export default function AccountsLayout() {
  return <Stack screenOptions={useStackOptions()} />;
}

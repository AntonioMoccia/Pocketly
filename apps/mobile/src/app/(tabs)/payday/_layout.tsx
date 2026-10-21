import { Stack } from "expo-router";
import { useStackOptions } from "@/components/stack";

// Aprendo una ripartizione dalla Home o da un movimento, sotto resta la lista:
// "indietro" riporta alle entrate.
export const unstable_settings = { anchor: "index" };

export default function PaydayLayout() {
  return <Stack screenOptions={useStackOptions()} />;
}

import { Stack } from "expo-router";
import { useStackOptions } from "@/components/stack";

// Aprendo un movimento o la coda dalla Home, sotto resta la lista: "indietro"
// riporta ai movimenti.
export const unstable_settings = { anchor: "index" };

export default function TransactionsLayout() {
  return <Stack screenOptions={useStackOptions()} />;
}

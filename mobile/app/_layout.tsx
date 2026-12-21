import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useTabletRotation } from "@/lib/device/rotation";
import { SessionProvider } from "@/lib/session";
import { usePalette } from "@/lib/theme";

export default function RootLayout() {
  // Tablets may be held sideways; phones stay upright.
  useTabletRotation();
  const palette = usePalette();

  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style={palette.mode === "dark" ? "light" : "dark"} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.background },
            headerStyle: { backgroundColor: palette.surface },
            headerTintColor: palette.primary,
            headerTitleStyle: { color: palette.text, fontWeight: "800" },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ title: "Chief" }} />
          <Stack.Screen name="bill/[id]" options={{ title: "Bill details" }} />
          <Stack.Screen name="sign-in" options={{ title: "Sign in", presentation: "modal" }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

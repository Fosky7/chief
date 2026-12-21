import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePalette } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** One tab's icon: filled in Chief violet when active, outline when not. */
function tabIcon(active: IconName, idle: IconName) {
  return function TabBarIcon({ focused, size, color }: { focused: boolean; size: number; color: ColorValue }) {
    return <Ionicons name={focused ? active : idle} color={color as string} size={size} />;
  };
}

/** Chief brand default: violet tab bar with a soft surface and top hairline. */
export default function TabsLayout() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.muted,
        tabBarActiveBackgroundColor: "transparent",
        // The shell blends into the tinted surface used by every screen.
        sceneStyle: { backgroundColor: palette.background },
        // Room for the icon and its label above the phone's own bottom bar.
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          borderTopWidth: 1,
          height: 62 + insets.bottom,
          paddingTop: 8,
          paddingBottom: insets.bottom + 8,
          shadowColor: palette.shadow,
          shadowOpacity: palette.mode === "dark" ? 0 : 0.14,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: -6 },
          elevation: 12,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "800", letterSpacing: 0.3 },
        tabBarItemStyle: { paddingVertical: 2 },
        tabBarIconStyle: { marginBottom: -2 },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: tabIcon("home", "home-outline") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: tabIcon("search", "search-outline") }} />
      <Tabs.Screen name="create" options={{ title: "Create", tabBarIcon: tabIcon("add-circle", "add-circle-outline") }} />
      <Tabs.Screen name="leaderboard" options={{ title: "Leaderboard", tabBarIcon: tabIcon("trophy", "trophy-outline") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: tabIcon("person", "person-outline") }} />
      {/* The dashboard is a stack entry pushed from Account and Create, not a tab. */}
      <Tabs.Screen name="dashboard" options={{ href: null }} />
      {/* __WALLET_TAB__ */}
    </Tabs>
  );
}

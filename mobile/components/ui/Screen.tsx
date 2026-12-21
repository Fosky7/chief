import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { spacing, usePalette } from "@/lib/theme";

/** A full screen that respects the notch, home bar and keyboard. On tablets the content is centred in a readable column; pass `wide` for screens that lay out their own columns. */
export function Screen({ children, scroll = true, wide = false }: { children: ReactNode; scroll?: boolean; wide?: boolean }) {
  const palette = usePalette();
  const { isTablet } = useLayout();
  const column = isTablet && !wide ? styles.column : null;
  const body = scroll
    ? <ScrollView contentContainerStyle={[styles.content, column]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    : column ? <View style={[styles.fill, column]}>{children}</View> : children;
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <View pointerEvents="none" style={styles.decor}>
        <View style={[styles.wash, styles.washTop, { backgroundColor: palette.primary }]} />
        <View style={[styles.wash, styles.washBottom, { backgroundColor: palette.accent ?? palette.primary }]} />
      </View>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {body}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  decor: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  wash: { position: "absolute", borderRadius: 999, opacity: 0.07 },
  washTop: { width: 320, height: 320, top: -140, right: -100 },
  washBottom: { width: 260, height: 260, bottom: -150, left: -110 },
});

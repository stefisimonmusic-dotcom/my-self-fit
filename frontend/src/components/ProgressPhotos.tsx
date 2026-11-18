import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Alert, Linking, Modal, Platform, Pressable, Text, View } from "react-native";

import { api, TOKEN_KEY } from "@/src/api";
import { formatDate } from "@/src/body";
import { Button, Card, Chip, Icon, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { uploadForm } from "@/src/utils/upload";

type Angle = "front" | "side" | "back";
type Photo = { id: string; date: string; angle: Angle; note: string; url: string | null };

const ANGLES: Angle[] = ["front", "side", "back"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const today = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

function confirm(title: string, msg: string, ok: string, onOk: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${msg}`)) onOk();
    return;
  }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: ok, onPress: onOk, style: ok === "Delete" ? "destructive" : "default" }]);
}

async function cameraAllowed(): Promise<boolean> {
  const cur = await ImagePicker.getCameraPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) {
    Alert.alert("Camera access is off", "Turn on camera access in Settings to take progress photos.", [
      { text: "Not now", style: "cancel" },
      { text: "Open Settings", onPress: () => Linking.openSettings() },
    ]);
    return false;
  }
  const ask = await new Promise<boolean>((resolve) =>
    Alert.alert("Take a progress photo", "Project SELF uses your camera only when you take a photo. Photos stay private to you.", [
      { text: "Not now", style: "cancel", onPress: () => resolve(false) },
      { text: "Continue", onPress: () => resolve(true) },
    ]),
  );
  if (!ask) return false;
  const res = await ImagePicker.requestCameraPermissionsAsync();
  if (!res.granted && !res.canAskAgain) {
    Alert.alert("Camera access is off", "You can still choose photos from your library, or enable the camera in Settings.", [
      { text: "OK", style: "cancel" },
      { text: "Open Settings", onPress: () => Linking.openSettings() },
    ]);
  }
  return res.granted;
}

export function ProgressPhotos() {
  const s = useStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [angle, setAngle] = useState<Angle>("front");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Photo | null>(null);
  const photos = useQuery({ queryKey: ["progress-photos"], queryFn: () => api<Photo[]>("/progress-photos") });
  const list = photos.data ?? [];

  const send = async (asset: ImagePicker.ImagePickerAsset) => {
    setBusy(true);
    try {
      const token = await storage.secureGet(TOKEN_KEY, "");
      const res = await uploadForm(`${process.env.EXPO_PUBLIC_BACKEND_URL}/api/progress-photos`, {
        fields: { date: today(), angle },
        files: { file: { uri: asset.uri, name: asset.fileName ?? "photo.jpg", mimeType: asset.mimeType ?? "image/jpeg" } },
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof body?.detail === "string" ? body.detail : "Upload failed. Please try again.");
      await qc.invalidateQueries({ queryKey: ["progress-photos"] });
      toast.show("Photo saved privately", "success");
    } catch (e: any) {
      toast.show(e.message ?? "Upload failed. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (source: "camera" | "library") => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsEditing: true, aspect: [3, 4] };
    if (source === "camera" && Platform.OS !== "web" && !(await cameraAllowed())) return;
    const r = source === "camera" && Platform.OS !== "web" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!r.canceled && r.assets[0]) await send(r.assets[0]);
  };

  const remove = (p: Photo) =>
    confirm("Delete photo?", "This permanently removes the photo.", "Delete", async () => {
      try {
        await api(`/progress-photos/${p.id}`, { method: "DELETE" });
        setOpen(null);
        await qc.invalidateQueries({ queryKey: ["progress-photos"] });
        toast.show("Photo deleted", "success");
      } catch (e: any) {
        toast.show(e.message, "error");
      }
    });

  return (
    <Card testID="body-photos-card">
      <View style={s.headRow}>
        <Text style={s.title}>Progress photos</Text>
        <View style={s.lock}>
          <Icon name="lock-closed-outline" size={12} color={colors.muted} />
          <Text style={s.muted}>Only you</Text>
        </View>
      </View>
      <View style={s.chips}>
        {ANGLES.map((a) => (
          <Chip key={a} label={cap(a)} selected={angle === a} onPress={() => setAngle(a)} testID={`photo-angle-${a}`} />
        ))}
      </View>
      <View style={s.actions}>
        {Platform.OS !== "web" ? (
          <Button title="Take photo" icon="camera-outline" small onPress={() => pick("camera")} loading={busy} testID="photo-camera-button" style={s.flex} />
        ) : null}
        <Button title="Upload" icon="image-outline" small variant="secondary" onPress={() => pick("library")} loading={busy} testID="photo-upload-button" style={s.flex} />
      </View>
      {list.length ? (
        <View style={s.grid} testID="photo-grid">
          {list.map((p) => (
            <Pressable key={p.id} style={s.thumbWrap} onPress={() => setOpen(p)} testID={`photo-thumb-${p.id}`}>
              {p.url ? <Image source={{ uri: p.url }} style={s.thumb} contentFit="cover" transition={150} /> : <View style={[s.thumb, s.missing]}><Icon name="image-outline" size={20} color={colors.muted} /></View>}
              <Text style={s.thumbLabel} numberOfLines={1}>{cap(p.angle)} · {formatDate(p.date)}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={[s.muted, s.empty]} testID="photo-empty">
          {photos.isLoading ? "Loading photos…" : "No photos yet. Take one from the same spot each month to see your progress."}
        </Text>
      )}

      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <View style={s.viewer} testID="photo-viewer">
          {open?.url ? <Image source={{ uri: open.url }} style={s.big} contentFit="contain" /> : null}
          <Text style={s.viewerText}>{open ? `${cap(open.angle)} · ${formatDate(open.date)}` : ""}</Text>
          <View style={s.actions}>
            <Button title="Close" variant="secondary" small onPress={() => setOpen(null)} testID="photo-viewer-close" style={s.flex} />
            <Button title="Delete" icon="trash-outline" variant="peach" small onPress={() => open && remove(open)} testID="photo-viewer-delete" style={s.flex} />
          </View>
        </View>
      </Modal>
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  flex: { flex: 1 },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  lock: { flexDirection: "row", alignItems: "center", gap: 4 },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  chips: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md },
  actions: { flexDirection: "row", gap: spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  thumbWrap: { width: "31%", gap: 4 },
  thumb: { width: "100%", aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: c.surfaceSecondary },
  missing: { alignItems: "center", justifyContent: "center" },
  thumbLabel: { color: c.muted, fontSize: 11 },
  empty: { marginTop: spacing.md },
  viewer: { flex: 1, backgroundColor: c.surface, padding: spacing.lg, paddingTop: spacing.xxl, gap: spacing.md, justifyContent: "center" },
  big: { width: "100%", flex: 1, borderRadius: radius.lg },
  viewerText: { color: c.onSurface, fontSize: font.base, textAlign: "center" },
}));

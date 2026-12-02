// Web live camera capture (getUserMedia -> video snapshot) + interactive
// HTML5 Canvas image cropper (aspect presets, rotate 90°, zoom, pan drag, caption).

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { PickedFile } from '@/lib/upload';
import { Button, Notice, type Palette } from '@/components/ui/UI';

type AspectPreset = 'free' | '1:1' | '4:3' | '3:4' | '16:9';

const ASPECT_OPTIONS: { value: AspectPreset; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Original', ratio: null },
  { value: '1:1', label: '1:1', ratio: 1 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '3:4', label: '3:4', ratio: 3 / 4 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
];

export function WebCameraModal({
  visible,
  p,
  onCapture,
  onPickFallback,
  onClose,
}: {
  visible: boolean;
  p: Palette;
  onCapture: (file: PickedFile) => void;
  onPickFallback: () => void;
  onClose: () => void;
}) {
  if (!visible) return null;
  return (
    <WebCameraInner
      p={p}
      onCapture={onCapture}
      onPickFallback={onPickFallback}
      onClose={onClose}
    />
  );
}

function WebCameraInner({
  p,
  onCapture,
  onPickFallback,
  onClose,
}: {
  p: Palette;
  onCapture: (file: PickedFile) => void;
  onPickFallback: () => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [ready, setReady] = useState(false);
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const [camError, setCamError] = useState<string | null>(
    supported ? null : 'Live browser camera is not available here. Use "Device picker" below.',
  );

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;

    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stopStream();
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setCamError(null);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setReady(false);
          setCamError('Could not access camera. Allow camera permission or pick a photo directly below.');
        }
      });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [supported, facing]);

  function takePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const uri = URL.createObjectURL(blob);
      onCapture({ uri, fileName: file.name, mimeType: 'image/jpeg', fileSize: blob.size, file });
    }, 'image/jpeg', 0.9);
  }

  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(5,6,7,0.94)', justifyContent: 'center', padding: 16 }}>
        <View style={{
          width: '100%', maxWidth: 500, alignSelf: 'center', borderRadius: 22, padding: 16, gap: 14,
          backgroundColor: p.card, borderWidth: 1, borderColor: p.border,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="camera-outline" size={20} color={p.accent} />
              <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }}>Take a photo</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close camera">
              <Ionicons name="close" size={22} color={p.textSecondary} />
            </Pressable>
          </View>

          {camError && <Notice text={camError} />}

          <View style={{
            width: '100%', height: 320, borderRadius: 16, overflow: 'hidden',
            backgroundColor: '#0A0B0D', borderWidth: 1, borderColor: p.border,
            alignItems: 'center', justifyContent: 'center',
          }}>
            {!camError && (
              <video
                ref={(el) => {
                  videoRef.current = el;
                  if (el && streamRef.current && el.srcObject !== streamRef.current) {
                    el.srcObject = streamRef.current;
                    void el.play().catch(() => {});
                  }
                }}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            )}
            {!ready && !camError && (
              <View style={{ position: 'absolute', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="large" color={p.accent} />
                <Text style={{ color: p.textSecondary, fontSize: 13 }}>Starting camera…</Text>
              </View>
            )}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              p={p}
              kind="outline"
              icon="camera-reverse-outline"
              label="Flip"
              onPress={() => { setReady(false); setFacing((f) => (f === 'environment' ? 'user' : 'environment')); }}
            />
            <Button
              p={p}
              kind="outline"
              icon="folder-open-outline"
              label="Device picker"
              onPress={onPickFallback}
            />
            <View style={{ flex: 1, minWidth: 140 }}>
              <Button
                p={p}
                icon="camera"
                label="Capture"
                disabled={!ready || !!camError}
                onPress={takePhoto}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function ImageCropSendModal({
  visible,
  file,
  initialText,
  p,
  sending,
  error,
  onRecrop,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  file: PickedFile | null;
  initialText?: string;
  p: Palette;
  sending: boolean;
  error?: string | null;
  onRecrop?: () => void;
  onConfirm: (file: PickedFile, caption: string) => void;
  onCancel: () => void;
}) {
  return (
    <WebCropInner
      key={file?.uri ?? 'empty'}
      visible={visible}
      file={file}
      initialText={initialText}
      p={p}
      sending={sending}
      error={error}
      onRecrop={onRecrop}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

function WebCropInner({
  visible,
  file,
  initialText,
  p,
  sending,
  error,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  file: PickedFile | null;
  initialText?: string;
  p: Palette;
  sending: boolean;
  error?: string | null;
  onRecrop?: () => void;
  onConfirm: (file: PickedFile, caption: string) => void;
  onCancel: () => void;
}) {
  const [caption, setCaption] = useState(initialText ?? '');
  const [aspect, setAspect] = useState<AspectPreset>('free');
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const [rotatedCanvas, setRotatedCanvas] = useState<HTMLCanvasElement | null>(null);
  const [rotatedUrl, setRotatedUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState({ w: 1, h: 1 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false, startX: 0, startY: 0, origX: 0, origY: 0,
  });

  useEffect(() => {
    if (!visible || !file?.uri) return;
    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const rw = rotation % 180 === 0 ? img.naturalWidth : img.naturalHeight;
      const rh = rotation % 180 === 0 ? img.naturalHeight : img.naturalWidth;
      const c = document.createElement('canvas');
      c.width = rw;
      c.height = rh;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.translate(rw / 2, rh / 2);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      }
      setRotatedCanvas(c);
      setRotatedUrl(c.toDataURL('image/jpeg', 0.92));
      setNaturalSize({ w: Math.max(1, rw), h: Math.max(1, rh) });
    };
    img.src = file.uri;
    return () => {
      cancelled = true;
    };
  }, [visible, file?.uri, rotation]);

  if (!visible || !file) return null;

  const selectedRatio = ASPECT_OPTIONS.find((a) => a.value === aspect)?.ratio ?? (naturalSize.w / naturalSize.h);
  const MAX_BOX_W = 300;
  const MAX_BOX_H = 260;
  let boxW = MAX_BOX_W;
  let boxH = Math.round(boxW / selectedRatio);
  if (boxH > MAX_BOX_H) {
    boxH = MAX_BOX_H;
    boxW = Math.round(boxH * selectedRatio);
  }

  const coverScale = Math.max(boxW / naturalSize.w, boxH / naturalSize.h);
  const scale = coverScale * zoom;
  const imgW = naturalSize.w * scale;
  const imgH = naturalSize.h * scale;
  const maxPanX = Math.max(0, (imgW - boxW) / 2);
  const maxPanY = Math.max(0, (imgH - boxH) / 2);
  const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, pan.x));
  const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, pan.y));

  function updateZoom(nextZoom: number) {
    const z = Math.max(1, Math.min(3, Math.round(nextZoom * 100) / 100));
    setZoom(z);
    if (z === 1 && aspect === 'free') setPan({ x: 0, y: 0 });
  }

  async function handleExportAndSend() {
    if (sending || exporting) return;
    if (!rotatedCanvas) {
      onConfirm(file!, caption.trim());
      return;
    }
    setExporting(true);
    try {
      const visLeft = (imgW - boxW) / 2 - clampedPanX;
      const visTop = (imgH - boxH) / 2 - clampedPanY;
      const sx = Math.max(0, visLeft / scale);
      const sy = Math.max(0, visTop / scale);
      const sw = Math.min(naturalSize.w - sx, boxW / scale);
      const sh = Math.min(naturalSize.h - sy, boxH / scale);

      const maxOut = 1600;
      const outScale = Math.min(1, maxOut / Math.max(sw, sh, 1));
      const outW = Math.max(1, Math.round(sw * outScale));
      const outH = Math.max(1, Math.round(sh * outScale));

      const out = document.createElement('canvas');
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext('2d');
      if (!ctx) {
        onConfirm(file!, caption.trim());
        return;
      }
      ctx.drawImage(rotatedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.88));
      if (!blob) {
        onConfirm(file!, caption.trim());
        return;
      }
      const croppedFile = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const uri = URL.createObjectURL(blob);
      onConfirm({ uri, fileName: croppedFile.name, mimeType: 'image/jpeg', fileSize: blob.size, file: croppedFile }, caption.trim());
    } finally {
      setExporting(false);
    }
  }

  const busy = sending || exporting;

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(5,6,7,0.94)', justifyContent: 'center', padding: 16 }}>
        <View style={{
          width: '100%', maxWidth: 460, alignSelf: 'center', borderRadius: 22, padding: 16, gap: 12,
          backgroundColor: p.card, borderWidth: 1, borderColor: p.border,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="crop-outline" size={20} color={p.accent} />
              <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }}>Crop &amp; send photo</Text>
            </View>
            <Pressable onPress={onCancel} disabled={busy} hitSlop={10} accessibilityLabel="Close photo editor">
              <Ionicons name="close" size={22} color={p.textSecondary} />
            </Pressable>
          </View>

          {error && <Notice text={error} />}

          {/* Aspect presets + Rotate */}
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {ASPECT_OPTIONS.map((opt) => {
              const on = aspect === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => { setAspect(opt.value); setPan({ x: 0, y: 0 }); }}
                  style={{
                    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1,
                    borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent + '22' : p.bg,
                  }}
                >
                  <Text style={{ color: on ? p.accent : p.textSecondary, fontSize: 12, fontWeight: '700' }}>{opt.label}</Text>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => { setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270)); setPan({ x: 0, y: 0 }); }}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5,
                borderRadius: 999, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg,
              }}
            >
              <Ionicons name="refresh-outline" size={14} color={p.text} />
              <Text style={{ color: p.text, fontSize: 12, fontWeight: '700' }}>Rotate</Text>
            </Pressable>
          </View>

          {/* Interactive crop frame */}
          <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 4, backgroundColor: '#0A0B0D', borderRadius: 14 }}>
            <div
              onPointerDown={(e) => {
                dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, origX: clampedPanX, origY: clampedPanY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!dragRef.current.active) return;
                setPan({
                  x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                  y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
                });
              }}
              onPointerUp={() => { dragRef.current.active = false; }}
              onPointerCancel={() => { dragRef.current.active = false; }}
              style={{
                position: 'relative',
                width: boxW,
                height: boxH,
                overflow: 'hidden',
                borderRadius: 10,
                border: `2px solid ${p.accent}`,
                cursor: 'grab',
                touchAction: 'none',
                userSelect: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {rotatedUrl && (
                <img
                  src={rotatedUrl}
                  alt="Crop preview"
                  draggable={false}
                  style={{
                    width: imgW,
                    height: imgH,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    transform: `translate(${clampedPanX}px, ${clampedPanY}px)`,
                    pointerEvents: 'none',
                  }}
                />
              )}
              {busy && (
                <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator size="large" color={p.accent} />
                </View>
              )}
            </div>
          </View>

          {/* Zoom controls */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ color: p.textSecondary, fontSize: 12 }}>Drag image to frame · Zoom {zoom.toFixed(1)}×</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => updateZoom(zoom - 0.25)}
                style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: p.bg, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="remove" size={16} color={p.text} />
              </Pressable>
              <Pressable onPress={() => updateZoom(zoom + 0.25)}
                style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: p.bg, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={16} color={p.text} />
              </Pressable>
            </View>
          </View>

          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Add a caption (optional)..."
            placeholderTextColor={p.textSecondary + '99'}
            selectionColor={p.accent}
            maxLength={500}
            editable={!busy}
            style={{
              backgroundColor: p.bg, color: p.text, borderRadius: 14, borderWidth: 1, borderColor: p.border,
              paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, outlineStyle: 'none',
            } as never}
          />

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button p={p} kind="outline" label="Cancel" disabled={busy} onPress={onCancel} />
            <View style={{ flex: 1 }}>
              <Button p={p} label="Send photo" icon="send" loading={busy} disabled={busy} onPress={() => void handleExportAndSend()} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

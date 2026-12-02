// Native photo preview & retake/recrop confirmation modal before uploading in chat.
// (On Android & iOS, ImagePicker.launchCameraAsync / launchImageLibraryAsync with
// allowsEditing: true provides the native crop & rotate screen right before this.)

import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { PickedFile } from '@/lib/upload';
import { Button, Notice, type Palette } from '@/components/ui/UI';

export function WebCameraModal(_props: {
  visible: boolean;
  p: Palette;
  onCapture: (file: PickedFile) => void;
  onPickFallback: () => void;
  onClose: () => void;
}) {
  return null;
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
    <NativePreviewInner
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

function NativePreviewInner({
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
  const [caption, setCaption] = useState(initialText ?? '');

  if (!visible || !file) return null;

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(5,6,7,0.94)', justifyContent: 'center', padding: 16 }}>
        <View style={{
          width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 22, padding: 16, gap: 14,
          backgroundColor: p.card, borderWidth: 1, borderColor: p.border,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="image-outline" size={20} color={p.accent} />
              <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }}>Preview photo</Text>
            </View>
            <Pressable onPress={onCancel} disabled={sending} hitSlop={10} accessibilityLabel="Close photo preview">
              <Ionicons name="close" size={22} color={p.textSecondary} />
            </Pressable>
          </View>

          <View style={{
            width: '100%', height: 300, borderRadius: 16, overflow: 'hidden',
            backgroundColor: '#0A0B0D', borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center',
          }}>
            <Image
              source={{ uri: file.uri }}
              style={{ width: '100%', height: '100%' }}
              contentFit="contain"
            />
            {sending && (
              <View style={{
                position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)',
                alignItems: 'center', justifyContent: 'center', gap: 8,
              }}>
                <ActivityIndicator size="large" color={p.accent} />
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13.5 }}>Uploading photo…</Text>
              </View>
            )}
          </View>

          {error && <Notice text={error} />}

          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Add a caption (optional)..."
            placeholderTextColor={p.textSecondary + '99'}
            selectionColor={p.accent}
            maxLength={500}
            editable={!sending}
            style={{
              backgroundColor: p.bg, color: p.text, borderRadius: 14, borderWidth: 1, borderColor: p.border,
              paddingHorizontal: 14, paddingVertical: 11, fontSize: 14.5,
            }}
          />

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {onRecrop && (
              <Button p={p} kind="outline" label="Retake / Crop" icon="crop-outline" disabled={sending} onPress={onRecrop} />
            )}
            <View style={{ flex: 1, minWidth: 130 }}>
              <Button p={p} label="Send photo" icon="send" loading={sending} disabled={sending}
                onPress={() => onConfirm(file, caption.trim())} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

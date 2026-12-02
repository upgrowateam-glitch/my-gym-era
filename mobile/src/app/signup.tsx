// Sign-up page (new User account) — gym photo background (assets/auth/signup-bg.jpg)
// with gold accents, like the login page.

import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { homeRouteFor, useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { fitzone as c, font } from '@/theme/colors';
import { useFitZoneFonts } from '@/lib/fonts';
import {
  AuthAccentProvider, AuthField, GlowCard, GOLD, Message, OrDivider, PhotoBackdrop, PhotoHeading, PrimaryButton,
  SocialButton, Tagline,
} from '@/components/auth/AuthUI';

const BACKGROUND = require('../../assets/auth/signup-bg.jpg');
const MIN_PASSWORD = 6;

export default function SignupScreen() {
  useFitZoneFonts();
  const { user, register } = useAuth();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [requireApproval, setRequireApproval] = useState(true);
  const [pendingRequest, setPendingRequest] = useState<{ email: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    api.get<{ requireApproval: boolean }>('/api/auth/signup-policy')
      .then((res) => {
        if (active) setRequireApproval(!!res.requireApproval);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (user) return <Redirect href={homeRouteFor(user)} />;
  const width = Math.min(screenW, 460);
  // The sign-up form is longer, so a little less photo shows above the heading.
  const photoSpace = Math.max(90, Math.min(screenH * 0.22, 230));

  async function submit() {
    setInfo(null);
    if (!name.trim() || !email.trim() || !password) {
      setError('Please fill in all fields.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await register(name.trim(), email.trim(), password);
      if (res.pendingApproval) {
        const submittedEmail = email.trim();
        setName('');
        setPassword('');
        setPendingRequest({
          email: submittedEmail,
          message: res.message || 'Waiting for approval. Your signup request has been sent to an admin. You can log in once an admin approves your account.',
        });
        return;
      }
      // Account created: sign in on the login page (email filled in); the fitness
      // profile form then opens after that first sign-in.
      router.replace({ pathname: '/login', params: { email: email.trim(), created: '1' } });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const notAvailable = (what: string) => {
    setError(null);
    setInfo(`${what} is not available yet.`);
  };

  return (
    <AuthAccentProvider value={GOLD}>
      <View style={styles.root}>
        <PhotoBackdrop source={BACKGROUND} />
        <SafeAreaView style={{ flex: 1 }}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: 24 }} keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
              <View style={{ width, paddingHorizontal: 20, gap: 14 }}>
                <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))}
                  style={styles.back} hitSlop={10} accessibilityLabel="Back to login">
                  <Ionicons name="chevron-back" size={24} color={c.text} />
                </Pressable>
                <View style={{ height: photoSpace }} />
                <PhotoHeading title="Join the Clan" caption="Create an account to begin" />

                {error && <Message text={error} />}
                {info && <Message text={info} kind="info" />}

                {pendingRequest ? (
                  <GlowCard>
                    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                      <View style={{
                        width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: GOLD.main + '22', borderWidth: 1, borderColor: GOLD.main + '55',
                      }}>
                        <Ionicons name="hourglass-outline" size={28} color={GOLD.main} />
                      </View>
                      <Text style={{ color: c.text, fontFamily: font.bold, fontSize: 19, textAlign: 'center' }}>
                        Waiting for admin approval
                      </Text>
                      <Text style={{ color: c.textSecondary, fontFamily: font.regular, fontSize: 14, textAlign: 'center', lineHeight: 20 }}>
                        {pendingRequest.message}
                      </Text>
                      <Text style={{ color: GOLD.main, fontFamily: font.semibold, fontSize: 13, textAlign: 'center' }}>
                        {pendingRequest.email}
                      </Text>
                    </View>
                    <PrimaryButton
                      label="Back to Log In"
                      icon="log-in-outline"
                      onPress={() => router.replace({ pathname: '/login', params: { email: pendingRequest.email } })}
                    />
                  </GlowCard>
                ) : (
                  <>
                    {!info && requireApproval && (
                      <Message text="Admin approval required: your account will be created only after an admin approves your request." kind="info" />
                    )}

                    <GlowCard>
                      <AuthField icon="person-outline" placeholder="Full Name" autoCapitalize="words"
                        autoComplete="name" value={name} onChangeText={setName} />
                      <AuthField icon="mail-outline" placeholder="Email Address" keyboardType="email-address"
                        autoComplete="email" value={email} onChangeText={setEmail} />
                      <AuthField icon="lock-closed-outline" placeholder={`Password (min. ${MIN_PASSWORD} characters)`} secure
                        autoComplete="new-password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
                      <PrimaryButton label={requireApproval ? 'Sign Up & Wait for Approval' : 'Create Account'} icon="arrow-forward" onPress={submit} loading={busy} />
                    </GlowCard>

                    <OrDivider />
                    <SocialButton label="Sign up with Apple" icon={<Ionicons name="logo-apple" size={24} color="#fff" />}
                      onPress={() => notAvailable('Apple sign-up')} />
                    <SocialButton label="Sign up with Google" icon={<Ionicons name="logo-google" size={20} color="#fff" />}
                      onPress={() => notAvailable('Google sign-up')} />
                  </>
                )}

                <View style={styles.row}>
                  <Text style={styles.muted}>Already have an account?</Text>
                  <Pressable onPress={() => router.replace('/login')} hitSlop={8}>
                    <Text style={styles.link}> Log In</Text>
                  </Pressable>
                </View>
                <Tagline />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </AuthAccentProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg },
  back: {
    position: 'absolute', top: 8, left: 20, zIndex: 1,
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  link: { color: GOLD.main, fontFamily: font.bold, fontSize: 14 },
  muted: { color: c.textSecondary, fontFamily: font.regular, fontSize: 14 },
  row: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', paddingVertical: 6 },
});

// ShamFit splash screen — shown once each time the app starts (~1.85 s).
// Animates the gold line-art logo drawing onto the canvas while the saved
// login is checked, then routes to the user's dashboard or /welcome -> /login.

import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { homeRouteFor, useAuth } from '@/lib/auth';
import { useFitZoneFonts } from '@/lib/fonts';
import { LoadingScreen } from '@/components/LoadingScreen';
import { GOLD } from '@/components/auth/AuthUI';
import { fitzone as c, font } from '@/theme/colors';

const SPLASH_MS = 1850;
const LOGO = require('../../assets/splash-icon.png');
/** Background matching app.json's expo-splash-screen for a seamless launch transition. */
const LOGO_BG = '#121312';
let splashPlayed = false; // per app start (module memory resets when the app restarts)

export default function Index() {
  const { loading, user, masqueradeRole, notice } = useAuth();
  const [playing] = useState(!splashPlayed); // decided once, when the screen first appears
  const [timeUp, setTimeUp] = useState(!playing);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => { splashPlayed = true; setTimeUp(true); }, SPLASH_MS);
    return () => clearTimeout(t);
  }, [playing]);

  if (timeUp && !loading) {
    return <Redirect href={user ? homeRouteFor(user, masqueradeRole) : notice ? '/login' : '/welcome'} />;
  }
  return playing ? <Splash /> : <LoadingScreen color={GOLD.main} background={c.bg} />;
}

function Splash() {
  const fontsReady = useFitZoneFonts();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const w = Math.min(screenW, 480);
  const [draw] = useState(() => new Animated.Value(0));
  const [glow] = useState(() => new Animated.Value(1));
  const [fade] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const native = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(draw, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }),
      Animated.sequence([
        Animated.delay(950),
        Animated.timing(glow, { toValue: 0, duration: 350, useNativeDriver: native }),
      ]),
      Animated.timing(progress, { toValue: 1, duration: SPLASH_MS, easing: Easing.out(Easing.quad), useNativeDriver: false }),
    ]).start();
  }, [draw, glow, progress]);

  useEffect(() => {
    if (fontsReady) Animated.timing(fade, { toValue: 1, duration: 350, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [fontsReady, fade]);

  const logo = Math.min(w * 0.82, screenH * 0.46, 360);
  const barW = Math.min(w * 0.42, 180);

  const maskTranslate = draw.interpolate({ inputRange: [0, 1], outputRange: [-logo, 0] });
  const counterTranslate = draw.interpolate({ inputRange: [0, 1], outputRange: [logo, 0] });
  const beamTranslate = draw.interpolate({ inputRange: [0, 1], outputRange: [-24, logo] });
  const scale = draw.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe}>
        <View style={[styles.column, { width: w }]}>
          <View style={{ flex: 1 }} />
          {/* Animated line-drawing sweep of the gold line-art logo */}
          <Animated.View style={[styles.logoBox, { width: logo, height: logo, transform: [{ scale }] }]}>
            <Image
              source={LOGO}
              contentFit="contain"
              style={{ position: 'absolute', width: logo, height: logo, opacity: 0.1 }}
              accessibilityIgnoresInvertColors
            />
            <View style={{ width: logo, height: logo, overflow: 'hidden' }}>
              <Animated.View style={{ width: logo, height: logo, overflow: 'hidden', transform: [{ translateX: maskTranslate }] }}>
                <Animated.View style={{ width: logo, height: logo, transform: [{ translateX: counterTranslate }] }}>
                  <Image source={LOGO} contentFit="contain" style={{ width: logo, height: logo }}
                    accessibilityLabel="ShamFit" />
                </Animated.View>
              </Animated.View>
              <Animated.View pointerEvents="none" style={{
                position: 'absolute', top: 0, bottom: 0, width: 28,
                opacity: glow,
                transform: [{ translateX: beamTranslate }],
              }}>
                <LinearGradient
                  colors={['transparent', 'rgba(201,166,107,0.45)', 'transparent']}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={{ flex: 1 }}
                />
              </Animated.View>
            </View>
          </Animated.View>

          <Animated.View style={[styles.bottom, { opacity: fade, flex: 1 }]}>
            {fontsReady && <>
              <Text style={styles.motto}>TRAIN  •  TRANSFORM  •  THRIVE</Text>
              <View style={{ flex: 1 }} />
              <Text style={styles.quote}>
                A healthier you is a <Text style={{ color: GOLD.main }}>stronger you</Text>
              </Text>
              <View style={[styles.track, { width: barW }]}>
                <Animated.View
                  style={[styles.fill, { width: progress.interpolate({ inputRange: [0, 1], outputRange: [0, barW] }) }]}
                />
              </View>
            </>}
          </Animated.View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LOGO_BG },
  safe: { flex: 1, alignItems: 'center' },
  column: { flex: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 40, alignItems: 'center' },
  logoBox: { alignItems: 'center', justifyContent: 'center' },
  motto: { color: GOLD.light, fontFamily: font.medium, fontSize: 12.5, letterSpacing: 2.6, marginTop: 8 },
  bottom: { alignItems: 'center', gap: 22, alignSelf: 'stretch' },
  quote: { color: c.text, fontFamily: font.semibold, fontSize: 18, textAlign: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: GOLD.main },
});

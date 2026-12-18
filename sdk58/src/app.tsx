import { Image } from 'expo-image';
import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { startInstance } from './cycle-state';
import { NativeViews } from './native-views';
import { restart } from './restart';

const AUTO_RUN_RESTARTS = 15;
const BLURHASH = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj';

const state = startInstance();
console.log(`[repro] cycle ${state.cycle}`);

/**
 * `expo55464://restart` restarts once (the measuring script sends one per cycle).
 * `expo55464://run?count=15` restarts `count` times on its own, `delayMs` apart.
 */
function handleUrl(url: string) {
  const [, action = '', query = ''] = /^expo55464:\/\/([a-z]+)\??(.*)$/.exec(url) ?? [];
  const params = Object.fromEntries(query.split('&').map((pair) => pair.split('=')));
  if (action === 'restart') {
    void restart(state, 0);
  } else if (action === 'run') {
    const count = Number(params.count ?? AUTO_RUN_RESTARTS);
    const delayMs = Number(params.delayMs ?? state.delayMs);
    void restart({ ...state, delayMs }, count - 1);
  }
}

export function App() {
  const { remaining } = state;

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (remaining <= 0) {
      if (state.cycle > 0) console.log(`[repro] done after ${state.cycle} restarts`);
      return;
    }
    const timer = setTimeout(() => void restart(state, remaining - 1), state.delayMs);
    return () => clearTimeout(timer);
  }, [remaining]);

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>expo/expo#55464</Text>
      <Text testID="cycle" style={styles.cycle}>
        Cycle {state.cycle}
      </Text>
      <Text style={styles.detail}>
        {remaining > 0 ? `${remaining} restarts left` : 'Idle'}
      </Text>
      <Pressable style={styles.button} onPress={() => void restart(state, 0)}>
        <Text style={styles.buttonText}>Restart once</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => void restart(state, AUTO_RUN_RESTARTS - 1)}
      >
        <Text style={styles.buttonText}>Run {AUTO_RUN_RESTARTS} restarts</Text>
      </Pressable>
      <Image style={styles.image} placeholder={{ blurhash: BLURHASH }} />
      <NativeViews />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { fontSize: 16, color: '#555' },
  cycle: { fontSize: 32, fontWeight: '600' },
  detail: { fontSize: 14, color: '#555' },
  button: { backgroundColor: '#222', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  buttonText: { color: '#fff', fontSize: 16 },
  image: { width: 120, height: 80, borderRadius: 8 },
});

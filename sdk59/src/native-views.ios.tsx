import { Button, Host, ProgressView, Slider, Text, Toggle, VStack } from '@expo/ui/swift-ui';

/** A few Expo (SwiftUI) views. */
export function NativeViews() {
  return (
    <Host matchContents>
      <VStack>
        <Text>@expo/ui</Text>
        <Button label="Button" onPress={() => {}} />
        <Toggle isOn label="Toggle" />
        <Slider value={0.4} />
        <ProgressView value={0.6} />
      </VStack>
    </Host>
  );
}

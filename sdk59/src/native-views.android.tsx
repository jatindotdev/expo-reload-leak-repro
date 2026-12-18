import {
  Button,
  CircularProgressIndicator,
  Column,
  Host,
  LinearProgressIndicator,
  Slider,
  Switch,
  Text,
} from '@expo/ui/jetpack-compose';

/** A few Expo (Jetpack Compose) views. Android registers every Expo view, rendered or not. */
export function NativeViews() {
  return (
    <Host matchContents>
      <Column>
        <Text>@expo/ui</Text>
        <Button onClick={() => {}}>
          <Text>Button</Text>
        </Button>
        <Switch value />
        <Slider value={0.4} />
        <LinearProgressIndicator progress={0.6} />
        <CircularProgressIndicator progress={0.3} />
      </Column>
    </Host>
  );
}

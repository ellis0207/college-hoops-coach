import { useGame } from './ui/store';
import { MainMenu } from './ui/screens/MainMenu';
import { Shell } from './ui/Shell';

export default function App() {
  const world = useGame((s) => s.world);
  return world ? <Shell /> : <MainMenu />;
}

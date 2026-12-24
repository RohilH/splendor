import { lazy, Suspense } from "react";
import { GemSprite } from "./art/gems";
import { HomeScreen } from "./features/home/HomeScreen";
import { SetupScreen } from "./features/home/SetupScreen";
import { parsePath, usePath } from "./lib/router";
import { ErrorBoundary } from "./ui/ErrorBoundary";

const LocalGameScreen = lazy(() =>
  import("./features/local/LocalGameScreen").then((module) => ({ default: module.LocalGameScreen })),
);

const OnlineScreen = lazy(async () => {
  if (import.meta.env.DEV) {
    const scene = new URLSearchParams(window.location.search).get("mock");
    if (scene !== null) await (await import("./dev/mockOnlineStore")).installMock(scene);
  }
  return { default: (await import("./features/online/OnlineScreen")).OnlineScreen };
});

const Gallery = import.meta.env.DEV ? lazy(() => import("./dev/Gallery")) : null;

const Screen = () => {
  const route = parsePath(usePath());
  if (Gallery && new URLSearchParams(window.location.search).has("gallery")) return <Gallery />;
  switch (route.name) {
    case "home":
      return <HomeScreen />;
    case "setup":
      return <SetupScreen key={route.mode} mode={route.mode} />;
    case "play":
      return <LocalGameScreen />;
    case "online":
      return <OnlineScreen code={route.code} />;
  }
};

const App = () => (
  <ErrorBoundary>
    <GemSprite />
    <Suspense fallback={<div className="loading" role="status">Loading…</div>}>
      <Screen />
    </Suspense>
  </ErrorBoundary>
);

export default App;

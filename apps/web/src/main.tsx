import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/mochiy-pop-one/latin-400.css";
import "@fontsource-variable/nunito";
import "@fontsource-variable/oswald";
import "@fontsource/bebas-neue/latin-400.css";
import "./index.css";
import { router } from "./router";
import { applyTheme, introduceScout, watchSystemTheme } from "./lib/appearance";

introduceScout();
applyTheme();
watchSystemTheme();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
});

// Lets the app open with no connection and be installed on a phone.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

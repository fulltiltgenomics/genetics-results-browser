import { lazy, Suspense, useMemo } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from "react-router";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { indigo, pink } from "@mui/material/colors";
import { AppShell } from "./features/page/AppShell";
import { NewVersionBanner } from "./features/page/NewVersionBanner";
import CircularProgress from "@mui/material/CircularProgress"; // Import a component for fallback
import { useMediaQuery } from "@mui/material";
import GeneEvidencePage from "./features/gene/GeneEvidencePage";
import { useThemeStore } from "./store/store.theme";
import { AuthProvider } from "./features/auth/AuthProvider";
import { QueryProvider } from "./features/auth/QueryClientProvider";
const TableContainer = lazy(() => import("./features/table/TableContainer"));
const About = lazy(() => import("./features/page/About"));
const ChangeLog = lazy(() => import("./features/page/ChangeLog"));
const LDContainer = lazy(() => import("./features/LDContainer"));
const ChatPage = lazy(() => import("./features/chat/ChatPage"));
const AdminPage = lazy(() => import("./features/admin/AdminPage"));

const LegacyAnnotateRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={`/anno${search}`} replace />;
};

// ChatPage renders its own shell, because its conversations fill the sidebar
const PageShell = () => (
  <AppShell kind="page">
    <Suspense fallback={<CircularProgress />}>
      <Outlet />
    </Suspense>
  </AppShell>
);

export const App = () => {
  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)");
  const { isDarkMode } = useThemeStore();
  const isActualDarkMode = isDarkMode ?? prefersDarkMode;

  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          primary: indigo,
          secondary: pink,
          mode: isActualDarkMode ? "dark" : "light",
        },
        components: {
          // unify tooltip font size across the app: plain MUI tooltips (e.g. the variant speech
          // bubble, data-type badges) were ~11px while the rich HtmlTooltip is 16px. match them.
          MuiTooltip: {
            styleOverrides: {
              tooltip: { fontSize: "1rem" },
            },
          },
        },
      }),
    [isDarkMode]
  );

  return (
    <BrowserRouter>
      <QueryProvider>
        <ThemeProvider theme={theme}>
          <CssBaseline enableColorScheme />
          <AuthProvider>
            <NewVersionBanner />
            <Suspense fallback={<CircularProgress sx={{ m: 2 }} />}>
              <Routes>
                <Route path="/" element={<ChatPage />} />
                <Route path="/chat" element={<ChatPage />} />
                <Route path="/chat/:sessionId" element={<ChatPage />} />
                {/* the tool lived at /annotate before /anno; shared ?q= links still point there */}
                <Route path="/annotate" element={<LegacyAnnotateRedirect />} />
                <Route element={<PageShell />}>
                  {/* variant annotation tool moved off / to /anno; ChatPage owns / (refactor.md §3) */}
                  {/* phenotype search is now a tab inside TableContainer (refactor.md §5), not a route */}
                  <Route path="/anno" element={<TableContainer />} />
                  <Route path="/gene" element={<GeneEvidencePage />} />
                  <Route path="/gene/:geneName" element={<GeneEvidencePage />} />
                  <Route path="/ld" element={<LDContainer />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/changelog" element={<ChangeLog />} />
                  <Route path="/admin" element={<AdminPage />} />
                </Route>
              </Routes>
            </Suspense>
          </AuthProvider>
        </ThemeProvider>
      </QueryProvider>
    </BrowserRouter>
  );
};

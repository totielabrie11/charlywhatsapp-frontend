import { useEffect, useRef, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch, Redirect, useLocation, Router as WouterRouter } from "wouter";
import { ClerkProvider, SignIn, SignUp, Show, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { Sidebar } from "@/components/layout";
import { useSocket, requestNotificationPermission } from "@/hooks/useSocket";
import { useCrmAutoSync } from "@/hooks/useCrmAutoSync";
import { SyncProvider } from "@/contexts/SyncContext";
import { SyncFloatingIndicator } from "@/components/SyncFloatingIndicator";
import { CalendarSyncBanner } from "@/components/CalendarSyncBanner";
import { CommitmentDetectedCard } from "@/components/CommitmentDetectedCard";
import { TaskReminderCard } from "@/components/TaskReminderCard";

// Pages
import Landing from "@/pages/landing";
import Dashboard from "@/pages/dashboard";
import Conversations from "@/pages/conversations";
import Clients from "@/pages/clients";
import ClientDetail from "@/pages/client-detail";
import Tasks from "@/pages/tasks";
import Pipeline from "@/pages/pipeline";
import Documents from "@/pages/documents";
import Settings from "@/pages/settings";
import NotFound from "@/pages/not-found";
import Marketing from "@/pages/marketing";
import MarketingCampaigns from "@/pages/marketing-campaigns";
import MarketingTemplates from "@/pages/marketing-templates";
import MarketingAssets from "@/pages/marketing-assets";
import MarketingSegments from "@/pages/marketing-segments";
import Calendar from "@/pages/calendar";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

// REQUIRED — copy verbatim. Resolves the key from window.location.hostname so the
// same build serves multiple Clerk custom domains. Do not inline the env var, leave
// publishableKey undefined, or replace publishableKeyFromHost with anything else.
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

// REQUIRED — copy verbatim. Empty in dev (Clerk hits dev FAPI directly), auto-set
// in prod. Do NOT gate on import.meta.env.PROD / NODE_ENV — the empty dev value
// is intentional, and any branching breaks the prod proxy.
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

// Clerk passes full paths to routerPush/routerReplace, but wouter's
// setLocation prepends the base — strip it to avoid doubling.
function stripBase(path: string): string {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;
}

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#005CA9",
    colorForeground: "#1E1E1E",
    colorMutedForeground: "#64748B",
    colorDanger: "#EF4444",
    colorBackground: "#FFFFFF",
    colorInput: "#FFFFFF",
    colorInputForeground: "#1E1E1E",
    colorNeutral: "#E2E8F0",
    fontFamily: "'Inter', sans-serif",
    borderRadius: "12px",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-2xl w-[440px] max-w-full overflow-hidden shadow-lg border border-border",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-foreground font-bold",
    headerSubtitle: "text-muted-foreground",
    socialButtonsBlockButtonText: "text-foreground font-medium",
    formFieldLabel: "text-foreground font-medium",
    footerActionLink: "text-primary font-semibold hover:opacity-80",
    footerActionText: "text-muted-foreground",
    dividerText: "text-muted-foreground",
    identityPreviewEditButton: "text-primary",
    formFieldSuccessText: "text-emerald-600",
    alertText: "text-foreground",
    logoBox: "flex justify-center mb-2",
    logoImage: "h-10 w-10 rounded-xl",
    socialButtonsBlockButton: "border border-border hover:bg-muted transition-colors",
    formButtonPrimary: "bg-primary hover:opacity-90 transition-opacity text-primary-foreground",
    formFieldInput: "border border-input bg-white text-foreground",
    footerAction: "text-center",
    dividerLine: "bg-border",
    alert: "border border-destructive/30 bg-destructive/5",
    otpCodeFieldInput: "border border-input bg-white text-foreground",
    formFieldRow: "",
    main: "gap-5",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

export function LogoutButton({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const { signOut } = useClerk();
  return (
    <button
      type="button"
      onClick={() => signOut({ redirectUrl: basePath || "/" })}
      className={className}
      title="Cerrar sesión"
      data-testid="button-logout"
    >
      {children ?? "Cerrar sesión"}
    </button>
  );
}

// Helps user's webview stay up-to-date when the signed-in user changes by invalidating the QueryClient cache.
function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

/**
 * Single authenticated shell — mounted ONCE for all authenticated routes.
 * SyncProvider lives here so it is NEVER destroyed during in-app navigation.
 * (Previously there were two separate AppInner mount points: one inside
 * HomeRedirect for "/" and one in the catch-all, which caused the SyncProvider
 * to be torn down on every route change.)
 */
function AppInner() {
  useSocket();
  // Socket-independent CRM consistency: runs on mount + tab-visibility change.
  useCrmAutoSync();

  useEffect(() => {
    requestNotificationPermission();
  }, []);

  return (
    <SyncProvider>
      <Sidebar>
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/conversations" component={Conversations} />
          <Route path="/clients" component={Clients} />
          <Route path="/clients/:id" component={ClientDetail} />
          <Route path="/tasks" component={Tasks} />
          <Route path="/pipeline" component={Pipeline} />
          <Route path="/documents" component={Documents} />
          <Route path="/marketing" component={Marketing} />
          <Route path="/marketing/campaigns" component={MarketingCampaigns} />
          <Route path="/marketing/templates" component={MarketingTemplates} />
          <Route path="/marketing/assets" component={MarketingAssets} />
          <Route path="/marketing/segments" component={MarketingSegments} />
          <Route path="/calendar" component={Calendar} />
          <Route path="/settings" component={Settings} />
          <Route component={NotFound} />
        </Switch>
      </Sidebar>
      <SyncFloatingIndicator />
      <CalendarSyncBanner />
      <CommitmentDetectedCard />
      <TaskReminderCard />
    </SyncProvider>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "Bienvenido de nuevo",
            subtitle: "Ingresá para acceder a tu espacio de trabajo",
          },
        },
        signUp: {
          start: {
            title: "Creá tu cuenta",
            subtitle: "Empezá a usar CharlyWhatsapp hoy",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          {/*
           * Single routing tree — AppInner is mounted in exactly ONE place so
           * SyncProvider is never destroyed when the user navigates between pages.
           *
           * Previously there were two separate Route entries that each rendered
           * AppInner (one for "/" via HomeRedirect, one in the catch-all), which
           * caused the SyncProvider to remount on every route change.
           */}
          <Switch>
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route>
              <Show when="signed-in">
                {/* Single persistent AppInner — survives all in-app navigation */}
                <AppInner />
              </Show>
              <Show when="signed-out">
                {/* Signed-out users always see Landing; no redirect needed */}
                <Landing />
              </Show>
            </Route>
          </Switch>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import DashboardLayout from "./components/DashboardLayout";
import Home from "./pages/Home";
import UploadPage from "./pages/Upload";
import RideDetailPage from "./pages/RideDetail";
import AnalysisPage from "./pages/Analysis";
import AnalysisDetailPage from "./pages/AnalysisDetail";
import StravaConnectPage from "./pages/StravaConnect";
import AboutAnalysisPage from "./pages/AboutAnalysis";
import ProfilePage from "./pages/Profile";

function Router() {
  return (
    <DashboardLayout>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/upload" component={UploadPage} />
        <Route path="/ride/:id" component={RideDetailPage} />
        <Route path="/analysis" component={AnalysisPage} />
        <Route path="/analysis/:id" component={AnalysisDetailPage} />
        <Route path="/strava" component={StravaConnectPage} />
        <Route path="/about" component={AboutAnalysisPage} />
        <Route path="/profile" component={ProfilePage} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </DashboardLayout>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;

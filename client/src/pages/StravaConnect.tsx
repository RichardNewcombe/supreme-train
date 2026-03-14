import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Link2, Unlink, Loader2, CheckCircle2, XCircle, Download,
  Clock, Zap, Heart, Bike, ChevronRight, RefreshCw, AlertTriangle,
  ExternalLink, Mountain,
} from "lucide-react";
import { useState, useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return "--:--";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatDistance(meters: number | null | undefined): string {
  if (!meters) return "-- km";
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "Unknown date";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getActivityIcon(type: string | undefined) {
  if (!type) return Bike;
  const t = type.toLowerCase();
  if (t.includes("ride") || t.includes("cycling") || t.includes("virtual")) return Bike;
  return Bike;
}

export default function StravaConnectPage() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const { data: status, isLoading: statusLoading, refetch: refetchStatus } = trpc.strava.status.useQuery();
  const exchangeCodeMutation = trpc.strava.exchangeCode.useMutation();
  const utils = trpc.useUtils();

  // Handle OAuth callback - check for ?code= in URL
  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const code = params.get("code");
    if (code && !exchangeCodeMutation.isPending && !exchangeCodeMutation.isSuccess) {
      // Exchange the code for tokens
      exchangeCodeMutation.mutateAsync({ code }).then((result) => {
        if (result.success) {
          toast.success(`Connected to Strava as ${result.athleteName}!`);
          utils.strava.status.invalidate();
          // Clean up the URL
          setLocation("/strava", { replace: true });
        } else {
          toast.error(result.error || "Strava connection failed");
          setLocation("/strava", { replace: true });
        }
      }).catch((err) => {
        toast.error(err.message || "Failed to connect to Strava");
        setLocation("/strava", { replace: true });
      });
    }
  }, [searchString]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Strava Connection</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Connect your Strava account to browse and import your ride history
        </p>
      </div>

      {statusLoading || exchangeCodeMutation.isPending ? (
        <Card className="bg-card border-border">
          <CardContent className="p-8 flex flex-col items-center justify-center gap-3">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {exchangeCodeMutation.isPending ? "Connecting to Strava..." : "Loading..."}
            </p>
          </CardContent>
        </Card>
      ) : status?.connected ? (
        <ConnectedView
          status={status}
          onDisconnect={() => {
            utils.strava.status.invalidate();
          }}
        />
      ) : (
        <ConnectPrompt />
      )}
    </div>
  );
}

function ConnectPrompt() {
  const redirectUri = `${window.location.origin}/strava`;
  const { data: authData } = trpc.strava.getAuthUrl.useQuery({ redirectUri });

  return (
    <div className="max-w-lg">
      <Card className="bg-card border-border">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#FC4C02", opacity: 0.9 }}>
              <svg viewBox="0 0 24 24" className="h-6 w-6 text-white" fill="currentColor">
                <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
              </svg>
            </div>
            <div>
              <CardTitle className="text-lg">Connect with Strava</CardTitle>
              <CardDescription>
                Authorize access to your Strava activities to import ride data
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 space-y-2">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Clicking the button below will redirect you to Strava to authorize this app. We only request <strong>read access</strong> to your activities.
            </p>
            <ul className="text-xs text-muted-foreground space-y-1 ml-4 list-disc">
              <li>View your activity history and details</li>
              <li>Access power, heart rate, and cadence data streams</li>
              <li>Works with all ride sources (Zwift, Wahoo, Garmin, outdoor rides)</li>
            </ul>
          </div>

          <Button
            className="w-full gap-2 text-white font-semibold"
            style={{ backgroundColor: "#FC4C02" }}
            onClick={() => {
              if (authData?.url) {
                window.location.href = authData.url;
              }
            }}
            disabled={!authData?.url}
          >
            <ExternalLink className="h-4 w-4" />
            Connect with Strava
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function ConnectedView({
  status,
  onDisconnect,
}: {
  status: { connected: boolean; athleteName: string | null; athleteId: number | null; profileUrl: string | null; lastSync: Date | null };
  onDisconnect: () => void;
}) {
  const [, setLocation] = useLocation();
  const disconnectMutation = trpc.strava.disconnect.useMutation();
  const [page, setPage] = useState(1);
  const [activityType, setActivityType] = useState<string>("all");
  const { data: activities, isLoading: activitiesLoading, refetch: refetchActivities } = trpc.strava.activities.useQuery({ page, perPage: 50 });
  const importMutation = trpc.strava.importActivity.useMutation();
  const [importingId, setImportingId] = useState<number | null>(null);
  const utils = trpc.useUtils();

  const filteredActivities = useMemo(() => {
    if (!activities) return [];
    if (activityType === "all") return activities;
    return activities.filter((a: any) => {
      const t = (a.type || a.sportType || "").toLowerCase();
      if (activityType === "ride") return t.includes("ride") || t.includes("cycling") || t.includes("virtual");
      return true;
    });
  }, [activities, activityType]);

  const handleDisconnect = async () => {
    await disconnectMutation.mutateAsync();
    toast.success("Strava account disconnected");
    onDisconnect();
  };

  const handleImport = async (activity: any) => {
    setImportingId(activity.id);
    try {
      const result = await importMutation.mutateAsync({
        activityId: activity.id,
        activityName: activity.name,
      });
      if (result.alreadyImported) {
        toast.info("This activity was already imported.");
      } else {
        toast.success(`Imported! ${result.intervalCount} intervals detected.`);
      }
      utils.rides.list.invalidate();
      setLocation(`/ride/${result.rideId}`);
    } catch (err: any) {
      toast.error(err.message || "Import failed");
    } finally {
      setImportingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Connection Status Card */}
      <Card className="bg-card border-border">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#FC4C02" }}>
                <svg viewBox="0 0 24 24" className="h-6 w-6 text-white" fill="currentColor">
                  <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{status.athleteName || "Strava Athlete"}</h3>
                  <Badge variant="outline" className="text-green-500 border-green-500/30 text-xs">
                    Connected
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Athlete ID: {status.athleteId}
                  {status.lastSync && ` · Last sync: ${new Date(status.lastSync).toLocaleString()}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetchActivities()}
                disabled={activitiesLoading}
                className="gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${activitiesLoading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive">
                    <Unlink className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Disconnect Strava Account?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will revoke access to your Strava data. Previously imported rides will not be affected.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDisconnect}>Disconnect</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Filter and Activities List */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">Strava Activities</h2>
            <div className="flex items-center gap-1">
              <Button
                variant={activityType === "all" ? "default" : "ghost"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setActivityType("all")}
              >
                All
              </Button>
              <Button
                variant={activityType === "ride" ? "default" : "ghost"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setActivityType("ride")}
              >
                Rides Only
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {filteredActivities.length} activities · Click import to analyze
          </p>
        </div>

        {activitiesLoading ? (
          <div className="grid gap-3">
            {[1, 2, 3, 4, 5].map(i => (
              <Card key={i} className="bg-card border-border animate-pulse">
                <CardContent className="p-4">
                  <div className="h-14 bg-muted rounded" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : filteredActivities.length === 0 ? (
          <Card className="bg-card border-border border-dashed">
            <CardContent className="p-8 flex flex-col items-center gap-3 text-center">
              <AlertTriangle className="h-8 w-8 text-muted-foreground" />
              <div>
                <h3 className="font-semibold">No activities found</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  No matching activities were found in your Strava account.
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-2">
            {filteredActivities.map((activity: any) => {
              const Icon = getActivityIcon(activity.type);
              return (
                <Card
                  key={activity.id}
                  className="bg-card border-border hover:border-primary/30 transition-all"
                >
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4 min-w-0 flex-1">
                        <div className="h-10 w-10 rounded-lg bg-orange-500/10 flex items-center justify-center shrink-0">
                          <Icon className="h-5 w-5 text-orange-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3 className="font-medium text-sm truncate">
                              {activity.name || "Activity"}
                            </h3>
                            {activity.type && (
                              <Badge variant="outline" className="text-xs shrink-0">
                                {activity.sportType || activity.type}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(activity.startDate)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-5 shrink-0">
                        <div className="hidden lg:flex items-center gap-5">
                          {activity.movingTime && (
                            <div className="flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                              <span className="font-mono text-xs">
                                {formatDuration(activity.movingTime)}
                              </span>
                            </div>
                          )}
                          {activity.distance && (
                            <div className="flex items-center gap-1.5">
                              <Bike className="h-3.5 w-3.5 text-muted-foreground" />
                              <span className="font-mono text-xs">{formatDistance(activity.distance)}</span>
                            </div>
                          )}
                          {activity.totalElevationGain > 0 && (
                            <div className="flex items-center gap-1.5">
                              <Mountain className="h-3.5 w-3.5 text-muted-foreground" />
                              <span className="font-mono text-xs">{Math.round(activity.totalElevationGain)}m</span>
                            </div>
                          )}
                          {activity.averageWatts && (
                            <div className="flex items-center gap-1.5">
                              <Zap className="h-3.5 w-3.5 text-chart-1" />
                              <span className="font-mono text-xs">{Math.round(activity.averageWatts)}W</span>
                            </div>
                          )}
                          {activity.weightedAverageWatts && (
                            <div className="flex items-center gap-1.5">
                              <Zap className="h-3.5 w-3.5 text-chart-4" />
                              <span className="font-mono text-xs">{Math.round(activity.weightedAverageWatts)}W NP</span>
                            </div>
                          )}
                          {activity.averageHeartrate && (
                            <div className="flex items-center gap-1.5">
                              <Heart className="h-3.5 w-3.5 text-chart-2" />
                              <span className="font-mono text-xs">{Math.round(activity.averageHeartrate)} bpm</span>
                            </div>
                          )}
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          disabled={importingId === activity.id || importMutation.isPending}
                          onClick={() => handleImport(activity)}
                        >
                          {importingId === activity.id ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Importing...
                            </>
                          ) : (
                            <>
                              <Download className="h-3.5 w-3.5" />
                              Import
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}

            {/* Pagination */}
            <div className="flex items-center justify-center gap-2 pt-4">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">Page {page}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={!activities || activities.length < 50}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

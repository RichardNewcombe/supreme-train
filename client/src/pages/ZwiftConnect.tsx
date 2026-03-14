import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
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
  Eye, EyeOff, Shield,
} from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "--:--";
  const seconds = Math.round(ms / 1000);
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

export default function ZwiftConnectPage() {
  const [, setLocation] = useLocation();
  const { data: status, isLoading: statusLoading, refetch: refetchStatus } = trpc.zwift.status.useQuery();
  const utils = trpc.useUtils();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Zwift Connection</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Connect your Zwift account to browse and import your ride history
        </p>
      </div>

      {statusLoading ? (
        <Card className="bg-card border-border">
          <CardContent className="p-8 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      ) : status?.connected ? (
        <ConnectedView
          status={status}
          onDisconnect={() => {
            utils.zwift.status.invalidate();
          }}
        />
      ) : (
        <ConnectForm
          onConnected={() => {
            utils.zwift.status.invalidate();
          }}
        />
      )}
    </div>
  );
}

function ConnectForm({ onConnected }: { onConnected: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const connectMutation = trpc.zwift.connect.useMutation();

  const handleConnect = async () => {
    if (!username.trim() || !password.trim()) {
      toast.error("Please enter both username and password");
      return;
    }

    const result = await connectMutation.mutateAsync({
      username: username.trim(),
      password,
    });

    if (result.success) {
      toast.success(`Connected as ${result.playerName}!`);
      onConnected();
    } else {
      toast.error(result.error || "Connection failed");
    }
  };

  return (
    <div className="max-w-lg">
      <Card className="bg-card border-border">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-orange-500/10 flex items-center justify-center">
              <Link2 className="h-5 w-5 text-orange-500" />
            </div>
            <div>
              <CardTitle className="text-lg">Connect Zwift Account</CardTitle>
              <CardDescription>
                Sign in with your Zwift credentials to access your ride history
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 flex items-start gap-2.5">
            <Shield className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <p className="text-xs text-muted-foreground leading-relaxed">
              Your credentials are encrypted and stored securely. They are only used to authenticate with Zwift's API to fetch your ride data. This uses the unofficial Zwift mobile API.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="zwift-email">Zwift Email</Label>
            <Input
              id="zwift-email"
              type="email"
              placeholder="your@email.com"
              value={username}
              onChange={e => setUsername(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleConnect()}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="zwift-password">Zwift Password</Label>
            <div className="relative">
              <Input
                id="zwift-password"
                type={showPassword ? "text" : "password"}
                placeholder="Your Zwift password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleConnect()}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button
            onClick={handleConnect}
            disabled={connectMutation.isPending || !username.trim() || !password.trim()}
            className="w-full gap-2"
          >
            {connectMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Connecting...
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" />
                Connect Zwift Account
              </>
            )}
          </Button>

          {connectMutation.isError && (
            <div className="rounded-lg bg-destructive/10 p-3 flex items-start gap-2">
              <XCircle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
              <p className="text-sm text-destructive">
                {connectMutation.error?.message || "Connection failed. Please check your credentials."}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ConnectedView({
  status,
  onDisconnect,
}: {
  status: { connected: boolean; username: string | null; playerName: string | null; playerId: number | null; lastSync: Date | null };
  onDisconnect: () => void;
}) {
  const [, setLocation] = useLocation();
  const disconnectMutation = trpc.zwift.disconnect.useMutation();
  const { data: activities, isLoading: activitiesLoading, refetch: refetchActivities } = trpc.zwift.activities.useQuery({ start: 0, limit: 50 });
  const importMutation = trpc.zwift.importActivity.useMutation();
  const [importingId, setImportingId] = useState<number | null>(null);
  const utils = trpc.useUtils();

  const handleDisconnect = async () => {
    await disconnectMutation.mutateAsync();
    toast.success("Zwift account disconnected");
    onDisconnect();
  };

  const handleImport = async (activity: any) => {
    setImportingId(activity.id);
    try {
      const result = await importMutation.mutateAsync({
        activityId: activity.id,
        activityName: activity.name || `Zwift Ride`,
      });
      toast.success(`Imported! ${result.intervalCount} intervals detected.`);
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
              <div className="h-12 w-12 rounded-lg bg-green-500/10 flex items-center justify-center">
                <CheckCircle2 className="h-6 w-6 text-green-500" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{status.playerName || status.username}</h3>
                  <Badge variant="outline" className="text-green-500 border-green-500/30 text-xs">
                    Connected
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {status.username} · Player ID: {status.playerId}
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
                    <AlertDialogTitle>Disconnect Zwift Account?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will remove your Zwift credentials. Previously imported rides will not be affected.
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

      {/* Activities List */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Zwift Activities</h2>
          <p className="text-xs text-muted-foreground">
            {activities?.length || 0} activities found · Click import to analyze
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
        ) : !activities || activities.length === 0 ? (
          <Card className="bg-card border-border border-dashed">
            <CardContent className="p-8 flex flex-col items-center gap-3 text-center">
              <AlertTriangle className="h-8 w-8 text-muted-foreground" />
              <div>
                <h3 className="font-semibold">No activities found</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  We couldn't find any recent activities in your Zwift account. This might be due to API limitations or no recent rides.
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-2">
            {activities.map((activity: any) => (
              <Card
                key={activity.id}
                className="bg-card border-border hover:border-primary/30 transition-all"
              >
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <div className="h-10 w-10 rounded-lg bg-orange-500/10 flex items-center justify-center shrink-0">
                        <Bike className="h-5 w-5 text-orange-500" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-medium text-sm truncate">
                          {activity.name || "Zwift Ride"}
                        </h3>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatDate(activity.startDate)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-5 shrink-0">
                      <div className="hidden lg:flex items-center gap-5">
                        {activity.durationSeconds && (
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-mono text-xs">
                              {Math.floor(activity.durationSeconds / 3600) > 0
                                ? `${Math.floor(activity.durationSeconds / 3600)}h ${Math.floor((activity.durationSeconds % 3600) / 60)}m`
                                : `${Math.floor(activity.durationSeconds / 60)}m`}
                            </span>
                          </div>
                        )}
                        {activity.distanceInMeters && (
                          <div className="flex items-center gap-1.5">
                            <Bike className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-mono text-xs">{formatDistance(activity.distanceInMeters)}</span>
                          </div>
                        )}
                        {activity.avgWatts && (
                          <div className="flex items-center gap-1.5">
                            <Zap className="h-3.5 w-3.5 text-chart-1" />
                            <span className="font-mono text-xs">{Math.round(activity.avgWatts)}W</span>
                          </div>
                        )}
                        {activity.avgHeartRate && (
                          <div className="flex items-center gap-1.5">
                            <Heart className="h-3.5 w-3.5 text-chart-2" />
                            <span className="font-mono text-xs">{Math.round(activity.avgHeartRate)} bpm</span>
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

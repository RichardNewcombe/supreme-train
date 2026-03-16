import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Bike, Clock, Zap, Heart, Upload, ChevronRight, Activity, Link2, BarChart3, Layers } from "lucide-react";
import { useLocation } from "wouter";

function formatDuration(seconds: number | null): string {
  if (!seconds) return "--:--";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

function formatDistance(meters: number | null): string {
  if (!meters) return "-- km";
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDate(date: Date | string | null): string {
  if (!date) return "Unknown date";
  const d = new Date(date);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(date: Date | string | null): string {
  if (!date) return "";
  const d = new Date(date);
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function Home() {
  const { data: rides, isLoading } = trpc.rides.list.useQuery();
  const [, setLocation] = useLocation();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Rides</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Select a ride to analyze intervals, heart rate drift, and recovery patterns
          </p>
        </div>
        <Button onClick={() => setLocation("/upload")} className="gap-2">
          <Upload className="h-4 w-4" />
          Upload FIT File
        </Button>
      </div>

      {!isLoading && rides && rides.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="bg-card border-border">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <Activity className="h-4.5 w-4.5 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Rides</p>
                <p className="text-lg font-bold">{rides.length}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card border-border">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-chart-1/10 flex items-center justify-center">
                <Layers className="h-4.5 w-4.5 text-chart-1" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Intervals</p>
                <p className="text-lg font-bold">{rides.reduce((sum, r) => sum + (r.intervalCount ?? 0), 0)}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card border-border">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-chart-2/10 flex items-center justify-center">
                <Clock className="h-4.5 w-4.5 text-chart-2" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Time</p>
                <p className="text-lg font-bold">{formatDuration(rides.reduce((sum, r) => sum + (r.durationSeconds ?? 0), 0))}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="bg-card border-border">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-chart-4/10 flex items-center justify-center">
                <Zap className="h-4.5 w-4.5 text-chart-4" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Avg Power</p>
                <p className="text-lg font-bold">
                  {(() => {
                    const withPower = rides.filter(r => r.avgPower);
                    return withPower.length > 0
                      ? `${Math.round(withPower.reduce((sum, r) => sum + r.avgPower!, 0) / withPower.length)}W`
                      : "--";
                  })()}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-3">
          {[1, 2, 3].map(i => (
            <Card key={i} className="bg-card border-border animate-pulse">
              <CardContent className="p-4">
                <div className="h-16 bg-muted rounded" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : !rides || rides.length === 0 ? (
        <Card className="bg-card border-border border-dashed">
          <CardContent className="p-12 flex flex-col items-center gap-4 text-center">
            <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
              <Bike className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h3 className="text-lg font-semibold">No rides yet</h3>
              <p className="text-muted-foreground text-sm mt-1 max-w-md">
                Connect your Strava account to browse and import rides, or upload a FIT file directly.
              </p>
            </div>
            <div className="flex items-center gap-3 mt-2">
              <Button onClick={() => setLocation("/strava")} className="gap-2">
                <Link2 className="h-4 w-4" />
                Connect Strava
              </Button>
              <Button onClick={() => setLocation("/upload")} variant="outline" className="gap-2">
                <Upload className="h-4 w-4" />
                Upload FIT File
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {rides.map(ride => (
            <Card
              key={ride.id}
              className="bg-card border-border hover:border-primary/40 transition-all cursor-pointer group"
              onClick={() => setLocation(`/ride/${ride.id}`)}
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <Activity className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold truncate">{ride.name}</h3>
                        <Badge variant="outline" className="text-xs shrink-0">
                          {ride.source === "strava" ? "Strava" : "Upload"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-xs text-muted-foreground">
                          {formatDate(ride.rideDate)} {formatTime(ride.rideDate)}
                        </p>
                        {ride.intervalCount > 0 && (
                          <span className="text-xs text-muted-foreground md:hidden">
                            · {ride.workIntervalCount} work / {ride.restIntervalCount} rest
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="hidden md:flex items-center gap-6">
                      <div className="flex items-center gap-1.5 text-sm">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-mono text-xs">{formatDuration(ride.durationSeconds)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-sm">
                        <Bike className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-mono text-xs">{formatDistance(ride.distanceMeters)}</span>
                      </div>
                      {ride.avgPower && (
                        <div className="flex items-center gap-1.5 text-sm">
                          <Zap className="h-3.5 w-3.5 text-chart-1" />
                          <span className="font-mono text-xs">{Math.round(ride.avgPower)}W avg</span>
                        </div>
                      )}
                      {ride.normalizedPower && (
                        <div className="flex items-center gap-1.5 text-sm">
                          <Zap className="h-3.5 w-3.5 text-chart-4" />
                          <span className="font-mono text-xs">{Math.round(ride.normalizedPower)}W NP</span>
                        </div>
                      )}
                      {ride.avgHeartRate && (
                        <div className="flex items-center gap-1.5 text-sm">
                          <Heart className="h-3.5 w-3.5 text-chart-2" />
                          <span className="font-mono text-xs">{Math.round(ride.avgHeartRate)} bpm</span>
                        </div>
                      )}
                      {ride.intervalCount > 0 && (
                        <div className="flex items-center gap-1.5 text-sm">
                          <BarChart3 className="h-3.5 w-3.5 text-chart-3" />
                          <span className="font-mono text-xs">
                            {ride.workIntervalCount}W / {ride.restIntervalCount}R
                          </span>
                        </div>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

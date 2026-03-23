import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft, Zap, Heart, Clock, Bike, Activity, BarChart3,
  Loader2, Gauge, TrendingUp, Flame, Settings2, ChevronDown, ChevronUp
} from "lucide-react";
import { useLocation, useParams } from "wouter";
import { useState, useMemo, useCallback } from "react";
import { toast } from "sonner";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, ReferenceArea, Legend, Area, ComposedChart
} from "recharts";

function formatDuration(seconds: number | null): string {
  if (!seconds) return "--:--";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatDistance(meters: number | null): string {
  if (!meters) return "--";
  return `${(meters / 1000).toFixed(1)} km`;
}

// Downsample data for chart performance
function downsample(data: any[], maxPoints: number = 800): any[] {
  if (data.length <= maxPoints) return data;
  const step = Math.ceil(data.length / maxPoints);
  return data.filter((_, i) => i % step === 0);
}

type PresetKey = "short" | "standard" | "long" | "custom";

const PRESET_INFO: Record<PresetKey, { label: string; description: string; icon: string }> = {
  short: { label: "Short", description: "30/30s, Tabata, micro-intervals", icon: "⚡" },
  standard: { label: "Standard", description: "Default for typical workouts", icon: "🎯" },
  long: { label: "Long", description: "Tempo, sweet spot, threshold (3min+)", icon: "🏔️" },
  custom: { label: "Custom", description: "Set your own parameters", icon: "⚙️" },
};

export default function RideDetailPage() {
  const params = useParams<{ id: string }>();
  const rideId = parseInt(params.id || "0");
  const [, setLocation] = useLocation();
  const [selectedInterval, setSelectedInterval] = useState<number | null>(null);
  const [showDetectionSettings, setShowDetectionSettings] = useState(false);
  const [activePreset, setActivePreset] = useState<PresetKey>("standard");
  const [customMinDuration, setCustomMinDuration] = useState(30);
  const [customMinZoneGap, setCustomMinZoneGap] = useState(40);
  const [customSmoothingWindow, setCustomSmoothingWindow] = useState(30);

  const { data: ride, isLoading } = trpc.rides.get.useQuery({ id: rideId });
  const { data: calorieData } = trpc.calories.estimateForRide.useQuery(
    { rideId },
    { enabled: !!ride }
  );

  const utils = trpc.useUtils();

  const redetectMutation = trpc.rides.redetectIntervals.useMutation({
    onSuccess: (data) => {
      toast.success(`Re-detected ${data.intervalCount} intervals`);
      utils.rides.get.invalidate({ id: rideId });
      utils.calories.estimateForRide.invalidate({ rideId });
    },
    onError: (err) => {
      toast.error("Re-detection failed: " + err.message);
    },
  });

  const analyzeMutation = trpc.analysis.analyzeInterval.useMutation({
    onSuccess: (data) => {
      toast.success("Analysis complete!");
      setLocation(`/analysis/${data.analysisId}`);
    },
    onError: (err) => {
      toast.error("Analysis failed: " + err.message);
    },
  });

  const dataPoints = useMemo(() => {
    if (!ride?.dataPoints) return [];
    return ride.dataPoints as any[];
  }, [ride]);

  const intervals = useMemo(() => {
    if (!ride?.detectedIntervals) return [];
    return ride.detectedIntervals as any[];
  }, [ride]);

  const chartData = useMemo(() => {
    return downsample(dataPoints).map(dp => {
      // Handle both FIT format (elapsed) and Strava format (timestamp)
      const elapsed = dp.elapsed ?? dp.timestamp ?? 0;
      return {
        elapsed,
        time: formatElapsed(elapsed),
        power: dp.power || 0,
        heartRate: dp.heartRate || 0,
        cadence: dp.cadence || 0,
      };
    });
  }, [dataPoints]);

  const workIntervals = useMemo(() => intervals.filter((i: any) => i.type === "work"), [intervals]);
  const restIntervals = useMemo(() => intervals.filter((i: any) => i.type === "rest"), [intervals]);

  const handleRedetect = useCallback(() => {
    if (activePreset === "custom") {
      redetectMutation.mutate({
        id: rideId,
        preset: "custom",
        minIntervalDuration: customMinDuration,
        minZoneGap: customMinZoneGap,
        smoothingWindow: customSmoothingWindow,
      });
    } else {
      redetectMutation.mutate({
        id: rideId,
        preset: activePreset,
      });
    }
  }, [activePreset, customMinDuration, customMinZoneGap, customSmoothingWindow, rideId, redetectMutation]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!ride) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Ride not found</p>
        <Button onClick={() => setLocation("/")} variant="outline" className="mt-4">
          Back to rides
        </Button>
      </div>
    );
  }

  const handleAnalyze = (intervalIdx: number) => {
    setSelectedInterval(intervalIdx);
    analyzeMutation.mutate({
      rideId: ride.id,
      targetIntervalIdx: intervalIdx,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight truncate">{ride.name}</h1>
          <p className="text-muted-foreground text-sm">
            {ride.rideDate ? new Date(ride.rideDate).toLocaleDateString("en-US", {
              weekday: "long", month: "long", day: "numeric", year: "numeric"
            }) : "Unknown date"}
          </p>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Clock className="h-4 w-4 mx-auto text-muted-foreground mb-1" />
            <p className="text-lg font-bold font-mono">{formatDuration(ride.durationSeconds)}</p>
            <p className="text-xs text-muted-foreground">Duration</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Bike className="h-4 w-4 mx-auto text-muted-foreground mb-1" />
            <p className="text-lg font-bold font-mono">{formatDistance(ride.distanceMeters)}</p>
            <p className="text-xs text-muted-foreground">Distance</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Zap className="h-4 w-4 mx-auto text-chart-1 mb-1" />
            <p className="text-lg font-bold font-mono">{ride.avgPower ? Math.round(ride.avgPower) : "--"}W</p>
            <p className="text-xs text-muted-foreground">Avg Power</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Zap className="h-4 w-4 mx-auto text-chart-4 mb-1" />
            <p className="text-lg font-bold font-mono">{ride.normalizedPower ? Math.round(ride.normalizedPower) : "--"}W</p>
            <p className="text-xs text-muted-foreground">NP</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Heart className="h-4 w-4 mx-auto text-chart-2 mb-1" />
            <p className="text-lg font-bold font-mono">{ride.avgHeartRate ? Math.round(ride.avgHeartRate) : "--"}</p>
            <p className="text-xs text-muted-foreground">Avg HR</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-3 text-center">
            <Gauge className="h-4 w-4 mx-auto text-chart-3 mb-1" />
            <p className="text-lg font-bold font-mono">{ride.avgCadence ? Math.round(ride.avgCadence) : "--"}</p>
            <p className="text-xs text-muted-foreground">Avg Cadence</p>
          </CardContent>
        </Card>
        {calorieData?.ride && (
          <Card className="bg-card border-border">
            <CardContent className="p-3 text-center">
              <Flame className="h-4 w-4 mx-auto text-orange-400 mb-1" />
              <p className="text-lg font-bold font-mono text-orange-400">{calorieData.ride.totalCalories}</p>
              <p className="text-xs text-muted-foreground">Est. Calories</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Power/HR Timeline Chart */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Ride Timeline
          </CardTitle>
        </CardHeader>
        <CardContent>
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.3 0.01 260)" />
                <XAxis
                  dataKey="elapsed"
                  tickFormatter={formatElapsed}
                  stroke="oklch(0.5 0.01 260)"
                  fontSize={11}
                  interval="preserveStartEnd"
                />
                <YAxis
                  yAxisId="power"
                  stroke="oklch(0.65 0.19 250)"
                  fontSize={11}
                  width={45}
                  label={{ value: "W", position: "insideTopLeft", offset: -5, style: { fontSize: 10, fill: "oklch(0.65 0.19 250)" } }}
                />
                <YAxis
                  yAxisId="hr"
                  orientation="right"
                  stroke="oklch(0.65 0.24 25)"
                  fontSize={11}
                  width={45}
                  label={{ value: "bpm", position: "insideTopRight", offset: -5, style: { fontSize: 10, fill: "oklch(0.65 0.24 25)" } }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "oklch(0.17 0.01 260)",
                    border: "1px solid oklch(0.28 0.01 260)",
                    borderRadius: "6px",
                    fontSize: 12,
                  }}
                  labelFormatter={(val) => formatElapsed(val as number)}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {/* Highlight work intervals */}
                {workIntervals.map((interval: any, idx: number) => (
                  <ReferenceArea
                    key={`work-${idx}`}
                    yAxisId="power"
                    x1={interval.startElapsed}
                    x2={interval.endElapsed}
                    fill="oklch(0.72 0.19 45)"
                    fillOpacity={0.08}
                  />
                ))}
                <Area
                  yAxisId="power"
                  type="monotone"
                  dataKey="power"
                  stroke="oklch(0.65 0.19 250)"
                  fill="oklch(0.65 0.19 250)"
                  fillOpacity={0.1}
                  strokeWidth={1}
                  dot={false}
                  name="Power (W)"
                />
                <Line
                  yAxisId="hr"
                  type="monotone"
                  dataKey="heartRate"
                  stroke="oklch(0.65 0.24 25)"
                  strokeWidth={1.5}
                  dot={false}
                  name="Heart Rate (bpm)"
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-64 flex items-center justify-center text-muted-foreground">
              No data points available
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detected Intervals */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Detected Intervals
              <Badge variant="secondary" className="ml-1">{intervals.length}</Badge>
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs"
                onClick={() => setShowDetectionSettings(!showDetectionSettings)}
              >
                <Settings2 className="h-3 w-3" />
                Detection Settings
                {showDetectionSettings ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Click "Analyze" on any interval to find all equivalent intervals and compare heart rate drift and recovery
          </p>

          {/* Detection Settings Panel */}
          {showDetectionSettings && (
            <div className="mt-4 p-4 rounded-lg border border-border bg-secondary/30 space-y-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                  Presets
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {(Object.entries(PRESET_INFO) as [PresetKey, typeof PRESET_INFO[PresetKey]][]).map(([key, info]) => (
                    <button
                      key={key}
                      onClick={() => {
                        setActivePreset(key);
                        if (key === "short") {
                          setCustomMinDuration(15);
                          setCustomMinZoneGap(25);
                          setCustomSmoothingWindow(10);
                        } else if (key === "standard") {
                          setCustomMinDuration(30);
                          setCustomMinZoneGap(40);
                          setCustomSmoothingWindow(30);
                        } else if (key === "long") {
                          setCustomMinDuration(120);
                          setCustomMinZoneGap(50);
                          setCustomSmoothingWindow(60);
                        }
                      }}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        activePreset === key
                          ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                          : "border-border hover:border-primary/30 bg-background"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-base">{info.icon}</span>
                        <span className="text-sm font-medium">{info.label}</span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-tight">{info.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Parameters - always visible, editable when custom is selected */}
              <div className={`space-y-3 transition-opacity ${activePreset === "custom" ? "opacity-100" : "opacity-50"}`}>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Parameters {activePreset !== "custom" && "(select Custom to edit)"}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="minDuration" className="text-xs">
                      Min Interval Duration
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="minDuration"
                        type="number"
                        min={5}
                        max={600}
                        value={customMinDuration}
                        onChange={(e) => {
                          setCustomMinDuration(parseInt(e.target.value) || 15);
                          setActivePreset("custom");
                        }}
                        disabled={activePreset !== "custom"}
                        className="font-mono text-sm h-8"
                      />
                      <span className="text-xs text-muted-foreground whitespace-nowrap">seconds</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Segments shorter than this are merged into neighbors</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="minZoneGap" className="text-xs">
                      Min Power Delta
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="minZoneGap"
                        type="number"
                        min={10}
                        max={200}
                        value={customMinZoneGap}
                        onChange={(e) => {
                          setCustomMinZoneGap(parseInt(e.target.value) || 25);
                          setActivePreset("custom");
                        }}
                        disabled={activePreset !== "custom"}
                        className="font-mono text-sm h-8"
                      />
                      <span className="text-xs text-muted-foreground whitespace-nowrap">watts</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Minimum watt difference between work and rest zones</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="smoothingWindow" className="text-xs">
                      Smoothing Window
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="smoothingWindow"
                        type="number"
                        min={3}
                        max={120}
                        value={customSmoothingWindow}
                        onChange={(e) => {
                          setCustomSmoothingWindow(parseInt(e.target.value) || 10);
                          setActivePreset("custom");
                        }}
                        disabled={activePreset !== "custom"}
                        className="font-mono text-sm h-8"
                      />
                      <span className="text-xs text-muted-foreground whitespace-nowrap">samples</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Lower = more sensitive to quick changes</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <p className="text-xs text-muted-foreground">
                  {activePreset !== "custom"
                    ? `Using "${PRESET_INFO[activePreset].label}" preset`
                    : `Custom: ${customMinDuration}s min / ${customMinZoneGap}W delta / ${customSmoothingWindow} smoothing`}
                </p>
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={handleRedetect}
                  disabled={redetectMutation.isPending}
                >
                  {redetectMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Activity className="h-3.5 w-3.5" />
                  )}
                  Re-detect Intervals
                </Button>
              </div>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {intervals.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground text-sm">
              <p>No structured intervals detected in this ride.</p>
              <p className="mt-1">Try adjusting the detection settings above — use "Short Intervals" for micro-intervals or lower the min power delta.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {/* Work Intervals */}
              {workIntervals.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
                    Work Intervals ({workIntervals.length})
                  </h4>
                  <div className="grid gap-2">
                    {workIntervals.map((interval: any) => (
                      <div
                        key={interval.id}
                        className={`flex items-center justify-between p-3 rounded-lg border transition-all ${
                          selectedInterval === interval.id
                            ? "border-primary bg-primary/5"
                            : "border-border hover:border-primary/30 bg-secondary/30"
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <Badge className="bg-chart-1/20 text-chart-1 border-chart-1/30 font-mono text-xs">
                              {Math.round(interval.avgPower)}W
                            </Badge>
                            <Badge variant="outline" className="font-mono text-xs">
                              {formatDuration(interval.duration)}
                            </Badge>
                          </div>
                          <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground">
                            {interval.avgHeartRate && (
                              <span className="flex items-center gap-1">
                                <Heart className="h-3 w-3 text-chart-2" />
                                {Math.round(interval.avgHeartRate)} bpm
                              </span>
                            )}
                            {interval.avgCadence && (
                              <span className="flex items-center gap-1">
                                <Gauge className="h-3 w-3 text-chart-3" />
                                {Math.round(interval.avgCadence)} rpm
                              </span>
                            )}
                            {calorieData?.intervals && (() => {
                              const cal = calorieData.intervals.find((c: any) => c.intervalIndex === intervals.indexOf(interval));
                              return cal ? (
                                <span className="flex items-center gap-1 text-orange-400">
                                  <Flame className="h-3 w-3" />
                                  {cal.totalCalories} kcal
                                </span>
                              ) : null;
                            })()}
                            <span>@ {formatElapsed(interval.startElapsed)}</span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5 text-xs"
                          onClick={() => handleAnalyze(interval.id)}
                          disabled={analyzeMutation.isPending && selectedInterval === interval.id}
                        >
                          {analyzeMutation.isPending && selectedInterval === interval.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <TrendingUp className="h-3 w-3" />
                          )}
                          Analyze
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Rest Intervals */}
              {restIntervals.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
                    Rest / Recovery Intervals ({restIntervals.length})
                  </h4>
                  <div className="grid gap-2">
                    {restIntervals.map((interval: any) => (
                      <div
                        key={interval.id}
                        className="flex items-center justify-between p-3 rounded-lg border border-border hover:border-primary/30 bg-secondary/20 transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <Badge className="bg-chart-5/20 text-chart-5 border-chart-5/30 font-mono text-xs">
                              {Math.round(interval.avgPower)}W
                            </Badge>
                            <Badge variant="outline" className="font-mono text-xs">
                              {formatDuration(interval.duration)}
                            </Badge>
                          </div>
                          <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground">
                            {interval.avgHeartRate && (
                              <span className="flex items-center gap-1">
                                <Heart className="h-3 w-3 text-chart-2" />
                                {Math.round(interval.avgHeartRate)} bpm
                              </span>
                            )}
                            <span>@ {formatElapsed(interval.startElapsed)}</span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1.5 text-xs"
                          onClick={() => handleAnalyze(interval.id)}
                          disabled={analyzeMutation.isPending && selectedInterval === interval.id}
                        >
                          {analyzeMutation.isPending && selectedInterval === interval.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <TrendingUp className="h-3 w-3" />
                          )}
                          Analyze
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

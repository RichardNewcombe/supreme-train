import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Activity, BarChart3, Heart, TrendingDown, Layers, GitCompare, Zap } from "lucide-react";

export default function AboutAnalysis() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
          <Activity className="h-8 w-8 text-primary" />
          How the Analysis Works
        </h1>
        <p className="text-muted-foreground mt-2 text-lg">
          A detailed explanation of the algorithms used to detect intervals, measure heart rate drift, and evaluate recovery performance.
        </p>
      </div>

      <Separator />

      {/* Overview */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Overview</h2>
        <p className="text-muted-foreground leading-relaxed">
          The Ride Analyzer processes your ride data through a multi-stage pipeline. First, it identifies distinct power zones in your ride using histogram analysis. Then it segments the ride into intervals based on those zones, classifies them as work or rest, and groups equivalent intervals together. Finally, it calculates heart rate drift within work intervals and recovery rates between them. The entire analysis runs in real-time using TypeScript, directly in the application server.
        </p>
      </section>

      {/* Stage 1: Power Zone Detection */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Zap className="h-5 w-5 text-primary" />
            </div>
            Stage 1: Power Zone Detection
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            The first step is to identify the distinct power levels present in your ride. For example, a typical interval workout might have three zones: recovery (~160W), tempo (~210W), and hard intervals (~370W).
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Algorithm: Wide-Bucket Histogram with Valley Detection</h4>
            <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside">
              <li>
                <strong className="text-foreground">Power smoothing</strong> &mdash; Raw power data is smoothed using a 30-second rolling average window to eliminate short spikes and noise from pedaling variations.
              </li>
              <li>
                <strong className="text-foreground">Histogram construction</strong> &mdash; A histogram is built using 25-watt buckets. Values below 20W (coasting/stopped) are excluded. This groups similar power outputs together while maintaining enough resolution to distinguish training zones.
              </li>
              <li>
                <strong className="text-foreground">Histogram smoothing</strong> &mdash; The histogram itself is smoothed with a 3-bucket window (75W effective width) to merge minor variations and reveal the dominant peaks.
              </li>
              <li>
                <strong className="text-foreground">Peak detection</strong> &mdash; Local maxima in the smoothed histogram are identified. A peak must contain at least 3% of total data points to be considered significant, filtering out noise from brief transitions.
              </li>
              <li>
                <strong className="text-foreground">Weighted center calculation</strong> &mdash; For each detected peak, the precise zone center is calculated as a weighted average of the surrounding raw histogram buckets, giving a more accurate power value than the bucket center alone.
              </li>
              <li>
                <strong className="text-foreground">Peak merging</strong> &mdash; Peaks within 40W of each other are merged using weighted averaging, preventing over-segmentation of zones that are close together.
              </li>
              <li>
                <strong className="text-foreground">Fallback: gap analysis</strong> &mdash; If only one zone is found but the data spans a wide range (P90 - P10 &gt; 100W), a gap-based approach is used. The sorted power data is scanned for the largest gaps (&gt;30W), and these natural breaks are used to define zone boundaries.
              </li>
            </ol>
          </div>

          <div className="bg-accent/30 rounded-lg p-4">
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">Example:</strong> For a ride with 2-minute intervals at 370W and 3-minute recoveries at 160W, the algorithm typically finds two zones centered around ~160W and ~370W. The 25W bucket size means 370W falls cleanly into the 350-375W bucket, while 160W falls into 150-175W, with a clear valley between them.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Stage 2: Interval Segmentation */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Layers className="h-5 w-5 text-primary" />
            </div>
            Stage 2: Interval Segmentation
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            Once power zones are identified, the ride is segmented into distinct intervals. Each data point is assigned to its nearest zone, and consecutive same-zone points are grouped into segments.
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Algorithm: Zone-Based Segmentation with Merging</h4>
            <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside">
              <li>
                <strong className="text-foreground">Zone assignment</strong> &mdash; Each smoothed power value is assigned to the nearest zone center using minimum Euclidean distance. A data point at 350W with zones at 160W and 370W would be assigned to the 370W zone.
              </li>
              <li>
                <strong className="text-foreground">Raw segmentation</strong> &mdash; Consecutive data points in the same zone are grouped into raw segments. Each segment records its start/end time, average power, and zone assignment.
              </li>
              <li>
                <strong className="text-foreground">Short segment merging</strong> &mdash; Segments shorter than 30 seconds are absorbed into the preceding segment. This eliminates brief zone transitions caused by momentary power fluctuations (e.g., a 5-second power dip during a hard interval).
              </li>
              <li>
                <strong className="text-foreground">Adjacent zone merging</strong> &mdash; After short segments are absorbed, any adjacent segments that now share the same zone are merged together, creating clean, continuous intervals.
              </li>
              <li>
                <strong className="text-foreground">Final filtering</strong> &mdash; Segments shorter than 30 seconds after all merging are discarded, ensuring only meaningful intervals remain.
              </li>
            </ol>
          </div>
        </CardContent>
      </Card>

      {/* Stage 3: Work/Rest Classification */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <BarChart3 className="h-5 w-5 text-primary" />
            </div>
            Stage 3: Work/Rest Classification
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            Each interval is classified as either a <strong>work</strong> interval (high intensity) or a <strong>rest</strong> interval (recovery/endurance).
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Classification Method</h4>
            <p className="text-sm text-muted-foreground">
              The work threshold is calculated as <strong>130% of the duration-weighted average power</strong> across all intervals. This adaptive threshold means:
            </p>
            <ul className="space-y-1 text-sm text-muted-foreground list-disc list-inside ml-2">
              <li>For a ride averaging 200W overall, intervals above 260W are classified as "work"</li>
              <li>The threshold automatically adapts to different fitness levels and workout intensities</li>
              <li>Duration-weighting prevents short spikes from skewing the average</li>
            </ul>
          </div>

          <p className="text-muted-foreground leading-relaxed text-sm">
            Each interval is also enriched with heart rate statistics (average, max, min, start, end) and cadence data, computed from the raw data points within that interval's time range.
          </p>
        </CardContent>
      </Card>

      {/* Stage 4: Interval Matching */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <GitCompare className="h-5 w-5 text-primary" />
            </div>
            Stage 4: Equivalent Interval Matching
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            When you select an interval to analyze, the system finds all other intervals in the ride that are "equivalent" &mdash; meaning they represent the same type of effort. This is what allows you to overlay and compare all repetitions of the same interval.
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Matching Criteria</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div className="space-y-1">
                <p className="font-medium text-foreground">Power Tolerance: &plusmn;15%</p>
                <p className="text-muted-foreground">An interval at 370W would match intervals between 315W and 426W. This accounts for natural power variation across repetitions due to fatigue or pacing.</p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-foreground">Duration Tolerance: &plusmn;35%</p>
                <p className="text-muted-foreground">A 120-second interval would match intervals between 78 and 162 seconds. The wider tolerance accounts for slight timing variations in interval execution.</p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground mt-2">
              Both criteria must be met simultaneously, and the interval type (work/rest) must match. This prevents matching a 2-minute hard effort with a 2-minute recovery period.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Stage 5: HR Drift Analysis */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Heart className="h-5 w-5 text-primary" />
            </div>
            Stage 5: Heart Rate Drift Analysis
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            Heart rate drift measures how much your heart rate increases during a constant-power effort. It's a key indicator of cardiovascular fatigue, dehydration, and aerobic decoupling. Higher drift within an interval suggests your cardiovascular system is working harder to maintain the same power output.
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Calculation Method: First-Half vs Second-Half Comparison</h4>
            <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside">
              <li>
                <strong className="text-foreground">Data extraction</strong> &mdash; For each work interval, all heart rate data points are collected with their elapsed time relative to the interval start.
              </li>
              <li>
                <strong className="text-foreground">Half-split averaging</strong> &mdash; The heart rate data is split at the midpoint. The average HR of the first half and second half are calculated independently.
              </li>
              <li>
                <strong className="text-foreground">Drift percentage</strong> &mdash; Drift is expressed as: <code className="bg-background px-1.5 py-0.5 rounded text-xs font-mono">((avgHR_second - avgHR_first) / avgHR_first) &times; 100</code>
              </li>
              <li>
                <strong className="text-foreground">Overall drift</strong> &mdash; The average drift across all equivalent work intervals gives the overall drift metric.
              </li>
              <li>
                <strong className="text-foreground">Progressive drift</strong> &mdash; The difference between the last interval's drift and the first interval's drift. A positive value indicates increasing cardiovascular fatigue across the workout.
              </li>
            </ol>
          </div>

          <div className="bg-accent/30 rounded-lg p-4">
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">Interpretation guide:</strong> A drift of 0-3% is normal for well-paced efforts. 3-5% suggests moderate fatigue or mild dehydration. Above 5% indicates significant cardiovascular strain. Comparing drift across intervals reveals how fatigue accumulates during a workout &mdash; if the 6th interval shows 8% drift while the 1st showed 2%, your body is clearly fatiguing.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Stage 6: Recovery Performance */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <TrendingDown className="h-5 w-5 text-primary" />
            </div>
            Stage 6: Recovery Performance
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            Recovery performance measures how quickly your heart rate drops between work intervals. Faster recovery indicates better cardiovascular fitness. Declining recovery rates across a workout reveal progressive fatigue.
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Calculation Method</h4>
            <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside">
              <li>
                <strong className="text-foreground">Peak HR capture</strong> &mdash; The maximum heart rate from the last 10 data points of each work interval is recorded as the peak HR.
              </li>
              <li>
                <strong className="text-foreground">Recovery HR capture</strong> &mdash; The minimum heart rate from the first 5 data points of the next work interval is recorded as the recovery HR. This represents how far HR dropped during the rest period.
              </li>
              <li>
                <strong className="text-foreground">HR drop</strong> &mdash; The absolute difference: <code className="bg-background px-1.5 py-0.5 rounded text-xs font-mono">peakHR - recoveryHR</code> (in bpm).
              </li>
              <li>
                <strong className="text-foreground">Recovery rate</strong> &mdash; Expressed as beats per minute of drop per minute of recovery time: <code className="bg-background px-1.5 py-0.5 rounded text-xs font-mono">hrDrop / (recoveryDuration / 60)</code> (bpm/min).
              </li>
              <li>
                <strong className="text-foreground">Recovery trend</strong> &mdash; The sequence of recovery rates across all rest periods. A declining trend indicates progressive fatigue reducing your body's ability to recover between efforts.
              </li>
            </ol>
          </div>

          <div className="bg-accent/30 rounded-lg p-4">
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">Interpretation guide:</strong> A recovery rate above 15 bpm/min indicates excellent cardiovascular fitness. 10-15 bpm/min is good. Below 5 bpm/min suggests significant fatigue or insufficient recovery time. Tracking recovery rates over weeks of similar workouts can reveal improvements in fitness.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* HR Overlay Visualization */}
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-xl">
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Layers className="h-5 w-5 text-primary" />
            </div>
            Heart Rate Overlay Visualization
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground leading-relaxed">
            The overlay chart aligns all equivalent intervals to a common time axis (0% to 100% of interval duration) so you can directly compare heart rate responses across repetitions. This normalization is essential because intervals may vary slightly in duration.
          </p>

          <div className="bg-muted/50 rounded-lg p-4 space-y-3">
            <h4 className="font-semibold text-sm uppercase tracking-wider text-primary">Time Normalization</h4>
            <p className="text-sm text-muted-foreground">
              Each data point's time is converted to a normalized value between 0 and 1 using: <code className="bg-background px-1.5 py-0.5 rounded text-xs font-mono">(elapsed - intervalStart) / intervalDuration</code>. This means a data point at the halfway mark of a 120-second interval and the halfway mark of a 115-second interval both map to 0.5, allowing direct comparison despite the duration difference.
            </p>
          </div>

          <p className="text-muted-foreground leading-relaxed text-sm">
            The overlay includes heart rate, power, and cadence traces for each interval repetition, color-coded to distinguish between repetitions. This makes it easy to spot patterns like progressive HR elevation across intervals (indicating fatigue) or power fade in later repetitions.
          </p>
        </CardContent>
      </Card>

      {/* Data Sources */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Data Sources</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground leading-relaxed">
            The analyzer supports two data sources, both producing the same internal data format for analysis:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-muted/50 rounded-lg p-4">
              <h4 className="font-semibold mb-2">Strava API</h4>
              <p className="text-sm text-muted-foreground">
                Connects via OAuth 2.0 to fetch your activity list and detailed stream data (time, power, heart rate, cadence, distance, altitude). Works with any ride source that syncs to Strava &mdash; Zwift, Wahoo, Garmin, outdoor rides with power meters, and more.
              </p>
            </div>
            <div className="bg-muted/50 rounded-lg p-4">
              <h4 className="font-semibold mb-2">FIT File Upload</h4>
              <p className="text-sm text-muted-foreground">
                Direct upload of .FIT files from your device or Zwift's activity folder (~Documents/Zwift/Activities/). FIT files contain the most granular data available, typically at 1-second recording intervals.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Technical Notes */}
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Technical Notes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">Minimum data requirements:</strong> The interval detection algorithm requires at least 30 data points to function. Rides shorter than ~30 seconds or with very sparse recording will not produce meaningful results.
          </p>
          <p>
            <strong className="text-foreground">Power data dependency:</strong> Interval detection relies on power data. Rides without a power meter (or estimated power from Strava) will have limited or no interval detection capability. Heart rate alone is not currently used for interval detection due to its delayed response characteristics.
          </p>
          <p>
            <strong className="text-foreground">Smoothing trade-offs:</strong> The 30-second power smoothing window balances noise reduction with responsiveness. Very short intervals (&lt;30 seconds) may not be detected as distinct segments. The 25W histogram bucket size means power differences smaller than ~25W may be grouped into the same zone.
          </p>
          <p>
            <strong className="text-foreground">Re-detection:</strong> If the automatic interval detection doesn't perfectly capture your workout structure, you can click "Re-detect Intervals" on any ride to re-run the algorithm. Future versions will include manual interval selection for fine-tuning.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

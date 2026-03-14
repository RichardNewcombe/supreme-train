import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BarChart3, ChevronRight, Activity, Loader2 } from "lucide-react";
import { useLocation } from "wouter";
import { useMemo } from "react";

export default function AnalysisPage() {
  const [, setLocation] = useLocation();
  const { data: rides, isLoading: ridesLoading } = trpc.rides.list.useQuery();

  // We'll show rides that have been analyzed
  const ridesWithData = useMemo(() => {
    if (!rides) return [];
    return rides.filter(r => r.avgPower);
  }, [rides]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Analysis History</h1>
        <p className="text-muted-foreground text-sm mt-1">
          View your saved interval analyses and performance comparisons
        </p>
      </div>

      {ridesLoading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : !ridesWithData || ridesWithData.length === 0 ? (
        <Card className="bg-card border-border border-dashed">
          <CardContent className="p-12 flex flex-col items-center gap-4 text-center">
            <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
              <BarChart3 className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h3 className="text-lg font-semibold">No analyses yet</h3>
              <p className="text-muted-foreground text-sm mt-1 max-w-md">
                Upload a ride and click "Analyze" on any detected interval to create your first analysis.
              </p>
            </div>
            <Button onClick={() => setLocation("/")} variant="outline" className="gap-2 mt-2">
              <Activity className="h-4 w-4" />
              Go to My Rides
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Select a ride to view its interval analyses:
          </p>
          <div className="grid gap-3">
            {ridesWithData.map(ride => (
              <Card
                key={ride.id}
                className="bg-card border-border hover:border-primary/40 transition-all cursor-pointer group"
                onClick={() => setLocation(`/ride/${ride.id}`)}
              >
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center">
                        <Activity className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm">{ride.name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {ride.rideDate ? new Date(ride.rideDate).toLocaleDateString() : "Unknown date"}
                          {ride.avgPower ? ` · ${Math.round(ride.avgPower)}W avg` : ""}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

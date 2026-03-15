import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  User, Weight, Calendar, Heart, Zap, Activity, Save, Loader2, Info,
} from "lucide-react";
import { useState, useEffect } from "react";
import { toast } from "sonner";

export default function ProfilePage() {
  const { data: profile, isLoading } = trpc.profile.get.useQuery();
  const updateMutation = trpc.profile.update.useMutation();
  const utils = trpc.useUtils();

  const [weightKg, setWeightKg] = useState<string>("");
  const [age, setAge] = useState<string>("");
  const [gender, setGender] = useState<string>("");
  const [maxHr, setMaxHr] = useState<string>("");
  const [restingHr, setRestingHr] = useState<string>("");
  const [ftp, setFtp] = useState<string>("");

  // Populate form when profile loads
  useEffect(() => {
    if (profile) {
      setWeightKg(profile.weightKg ? String(profile.weightKg) : "");
      setAge(profile.age ? String(profile.age) : "");
      setGender(profile.gender || "");
      setMaxHr(profile.maxHr ? String(profile.maxHr) : "");
      setRestingHr(profile.restingHr ? String(profile.restingHr) : "");
      setFtp(profile.ftp ? String(profile.ftp) : "");
    }
  }, [profile]);

  const handleSave = async () => {
    try {
      await updateMutation.mutateAsync({
        weightKg: weightKg ? parseFloat(weightKg) : null,
        age: age ? parseInt(age) : null,
        gender: gender === "male" || gender === "female" ? gender : null,
        maxHr: maxHr ? parseInt(maxHr) : null,
        restingHr: restingHr ? parseInt(restingHr) : null,
        ftp: ftp ? parseInt(ftp) : null,
      });
      utils.profile.get.invalidate();
      toast.success("Profile updated successfully");
    } catch (err: any) {
      toast.error(err.message || "Failed to update profile");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Athlete Profile</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Set your physical metrics for accurate calorie estimation and analysis
        </p>
      </div>

      {/* Info Card */}
      <Card className="bg-primary/5 border-primary/20">
        <CardContent className="p-4">
          <div className="flex gap-3">
            <Info className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div className="text-sm text-muted-foreground">
              <p>
                Weight and age are used for calorie burn estimation. If you connect Strava, your weight will be
                automatically imported. You can override any value manually.
              </p>
              <p className="mt-1.5">
                <strong className="text-foreground">Gender</strong> enables the more accurate HR-based Keytel calorie formula.
                Without it, power-based estimation is used (still accurate for cycling).
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Body Metrics */}
      <Card className="bg-card border-border">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            Body Metrics
          </CardTitle>
          <CardDescription>Used for calorie estimation</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="weight" className="flex items-center gap-2 text-sm">
                <Weight className="h-3.5 w-3.5 text-muted-foreground" />
                Weight (kg)
                {profile?.weightSource === "strava" && (
                  <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-orange-400 border-orange-400/30">
                    from Strava
                  </Badge>
                )}
              </Label>
              <Input
                id="weight"
                type="number"
                step="0.1"
                min="20"
                max="300"
                placeholder="e.g. 75"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="age" className="flex items-center gap-2 text-sm">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                Age (years)
              </Label>
              <Input
                id="age"
                type="number"
                min="10"
                max="120"
                placeholder="e.g. 35"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label className="flex items-center gap-2 text-sm">
              Gender
            </Label>
            <Select value={gender} onValueChange={setGender}>
              <SelectTrigger className="w-full sm:w-48">
                <SelectValue placeholder="Select gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">Male</SelectItem>
                <SelectItem value="female">Female</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Optional. Enables HR-based calorie formula for more accurate estimates when power data is unavailable.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Performance Metrics */}
      <Card className="bg-card border-border">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Performance Metrics
          </CardTitle>
          <CardDescription>Optional - improves analysis accuracy</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="maxHr" className="flex items-center gap-2 text-sm">
                <Heart className="h-3.5 w-3.5 text-red-400" />
                Max HR (bpm)
              </Label>
              <Input
                id="maxHr"
                type="number"
                min="100"
                max="250"
                placeholder="e.g. 190"
                value={maxHr}
                onChange={(e) => setMaxHr(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="restingHr" className="flex items-center gap-2 text-sm">
                <Heart className="h-3.5 w-3.5 text-blue-400" />
                Resting HR (bpm)
              </Label>
              <Input
                id="restingHr"
                type="number"
                min="30"
                max="120"
                placeholder="e.g. 55"
                value={restingHr}
                onChange={(e) => setRestingHr(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ftp" className="flex items-center gap-2 text-sm">
                <Zap className="h-3.5 w-3.5 text-yellow-400" />
                FTP (watts)
              </Label>
              <Input
                id="ftp"
                type="number"
                min="50"
                max="600"
                placeholder="e.g. 250"
                value={ftp}
                onChange={(e) => setFtp(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Max HR and FTP help refine zone-based analysis. Resting HR improves HR-based calorie estimates.
          </p>
        </CardContent>
      </Card>

      {/* Save Button */}
      <div className="flex justify-end">
        <Button
          onClick={handleSave}
          disabled={updateMutation.isPending}
          className="gap-2"
        >
          {updateMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save Profile
        </Button>
      </div>
    </div>
  );
}

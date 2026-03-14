import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Upload, FileUp, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useState, useCallback } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

export default function UploadPage() {
  const [, setLocation] = useLocation();
  const [isDragging, setIsDragging] = useState(false);
  const [uploadState, setUploadState] = useState<"idle" | "reading" | "uploading" | "success" | "error">("idle");
  const [fileName, setFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const uploadMutation = trpc.rides.upload.useMutation({
    onSuccess: (data) => {
      setUploadState("success");
      toast.success(`Ride uploaded! ${data.intervalCount} intervals detected.`);
      setTimeout(() => {
        setLocation(`/ride/${data.rideId}`);
      }, 1000);
    },
    onError: (err) => {
      setUploadState("error");
      setErrorMsg(err.message);
      toast.error("Upload failed: " + err.message);
    },
  });

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".fit")) {
      toast.error("Please upload a .FIT file");
      return;
    }

    setFileName(file.name);
    setUploadState("reading");
    setErrorMsg("");

    try {
      const buffer = await file.arrayBuffer();
      const base64 = btoa(
        new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), "")
      );

      setUploadState("uploading");
      uploadMutation.mutate({
        fileName: file.name,
        fileData: base64,
      });
    } catch (err: any) {
      setUploadState("error");
      setErrorMsg(err.message || "Failed to read file");
    }
  }, [uploadMutation]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const reset = () => {
    setUploadState("idle");
    setFileName("");
    setErrorMsg("");
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Upload FIT File</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Upload a .FIT file from your Zwift ride to analyze intervals and performance
        </p>
      </div>

      <Card className="bg-card border-border">
        <CardContent className="p-6">
          {uploadState === "idle" ? (
            <label
              className={`flex flex-col items-center justify-center gap-4 p-12 border-2 border-dashed rounded-lg cursor-pointer transition-all ${
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40 hover:bg-accent/30"
              }`}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
            >
              <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center">
                <Upload className="h-8 w-8 text-primary" />
              </div>
              <div className="text-center">
                <p className="font-semibold">Drop your FIT file here</p>
                <p className="text-sm text-muted-foreground mt-1">
                  or click to browse
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Supports .FIT files from Zwift (typically found in ~/Documents/Zwift/Activities)
              </p>
              <input
                type="file"
                accept=".fit,.FIT"
                className="hidden"
                onChange={handleInputChange}
              />
            </label>
          ) : (
            <div className="flex flex-col items-center gap-4 p-8">
              {uploadState === "reading" && (
                <>
                  <Loader2 className="h-10 w-10 text-primary animate-spin" />
                  <div className="text-center">
                    <p className="font-semibold">Reading file...</p>
                    <p className="text-sm text-muted-foreground mt-1">{fileName}</p>
                  </div>
                </>
              )}
              {uploadState === "uploading" && (
                <>
                  <Loader2 className="h-10 w-10 text-primary animate-spin" />
                  <div className="text-center">
                    <p className="font-semibold">Parsing and analyzing ride data...</p>
                    <p className="text-sm text-muted-foreground mt-1">{fileName}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      Detecting intervals and calculating metrics
                    </p>
                  </div>
                </>
              )}
              {uploadState === "success" && (
                <>
                  <CheckCircle2 className="h-10 w-10 text-green-500" />
                  <div className="text-center">
                    <p className="font-semibold text-green-500">Upload successful!</p>
                    <p className="text-sm text-muted-foreground mt-1">Redirecting to ride analysis...</p>
                  </div>
                </>
              )}
              {uploadState === "error" && (
                <>
                  <AlertCircle className="h-10 w-10 text-destructive" />
                  <div className="text-center">
                    <p className="font-semibold text-destructive">Upload failed</p>
                    <p className="text-sm text-muted-foreground mt-1">{errorMsg}</p>
                  </div>
                  <Button onClick={reset} variant="outline" className="mt-2">
                    Try again
                  </Button>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium text-muted-foreground">Where to find your FIT files</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-start gap-3">
            <div className="h-6 w-6 rounded bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <span className="text-xs font-bold text-primary">1</span>
            </div>
            <div>
              <p className="font-medium">Local Files</p>
              <p className="text-muted-foreground text-xs mt-0.5">
                <code className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono">~/Documents/Zwift/Activities/</code>
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="h-6 w-6 rounded bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <span className="text-xs font-bold text-primary">2</span>
            </div>
            <div>
              <p className="font-medium">Zwift Website</p>
              <p className="text-muted-foreground text-xs mt-0.5">
                Download from <span className="font-mono">my.zwift.com/feed</span> - click on any activity to export
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="h-6 w-6 rounded bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <span className="text-xs font-bold text-primary">3</span>
            </div>
            <div>
              <p className="font-medium">ZwiftPower</p>
              <p className="text-muted-foreground text-xs mt-0.5">
                Bulk download from the Activities tab on your ZwiftPower profile
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

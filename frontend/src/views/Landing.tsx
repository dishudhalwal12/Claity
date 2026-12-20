import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { BENCHMARK_SNAPSHOT } from "../data/benchmarkSnapshot";
import type { View } from "../App";
import "../components/landing/landing.css";
import HeroSection from "../components/landing/HeroSection";
import PipelineBento from "../components/landing/PipelineBento";
import UseCaseDeck from "../components/landing/UseCaseDeck";
import ExtensionShowcase from "../components/landing/ExtensionShowcase";
import PlatformGrid from "../components/landing/PlatformGrid";

export default function Landing({
  go,
  requireAuth,
}: {
  go: (v: View) => void;
  requireAuth?: (action?: () => void) => void;
}) {
  const benchQuery = useQuery({
    queryKey: ["benchmarks"],
    queryFn: api.benchmarks,
    retry: 0,
    staleTime: 60_000,
  });

  const isLive = Boolean(benchQuery.data);
  const ev = benchQuery.data ?? BENCHMARK_SNAPSHOT;

  return (
    <div className="bl-landing -mb-24 pb-24 lg:-mb-12 lg:pb-12">
      <HeroSection go={go} requireAuth={requireAuth} />
      <PipelineBento ev={ev} isLive={isLive} />
      <UseCaseDeck go={go} />
      <ExtensionShowcase />
      <PlatformGrid go={go} ev={ev} isLive={isLive} requireAuth={requireAuth} />
    </div>
  );
}

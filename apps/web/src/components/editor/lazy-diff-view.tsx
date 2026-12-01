"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/** Monaco touches the browser as it loads, so the diff view never renders on the server. */
export const LazyDiffView = dynamic(() => import("./diff-view"), {
  ssr: false,
  loading: () => <Skeleton className="absolute inset-0 rounded-none" />,
});

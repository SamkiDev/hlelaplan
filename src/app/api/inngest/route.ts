import { serve } from "inngest/next";
import { inngest } from "@/lib/workflows/client";
import { functions } from "@/lib/workflows/functions";

/** The workflow engine calls this endpoint to run HlelaPlan's workflows step by step. */
export const { GET, POST, PUT } = serve({ client: inngest, functions });

export const dynamic = "force-dynamic";
export const maxDuration = 60;

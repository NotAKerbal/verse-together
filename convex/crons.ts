import { cronJobs } from "convex/server";
import { api, internal } from "./_generated/api";

const crons = cronJobs();

crons.daily("sweep stale citation cache", { hourUTC: 6, minuteUTC: 0 }, api.cache.sweepStaleCitations, {});
crons.interval("sweep native sign-in handoffs", { minutes: 15 }, internal.nativeSignIn.sweepExpired, {});
crons.interval("sweep stale chapter guide jobs", { minutes: 5 }, internal.chapterGuides.sweepStaleJobs, {});

export default crons;

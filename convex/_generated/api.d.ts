/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accountDeletion from "../accountDeletion.js";
import type * as annotationRules from "../annotationRules.js";
import type * as annotations from "../annotations.js";
import type * as auth from "../auth.js";
import type * as authEmail from "../authEmail.js";
import type * as authEnvironment from "../authEnvironment.js";
import type * as authMigration from "../authMigration.js";
import type * as authProxy from "../authProxy.js";
import type * as authRateLimit from "../authRateLimit.js";
import type * as cache from "../cache.js";
import type * as chapterGuideBudget from "../chapterGuideBudget.js";
import type * as chapterGuideContent from "../chapterGuideContent.js";
import type * as chapterGuideEvidence from "../chapterGuideEvidence.js";
import type * as chapterGuideProviders from "../chapterGuideProviders.js";
import type * as chapterGuideValidators from "../chapterGuideValidators.js";
import type * as chapterGuideWorker from "../chapterGuideWorker.js";
import type * as chapterGuides from "../chapterGuides.js";
import type * as chapterInsights from "../chapterInsights.js";
import type * as crons from "../crons.js";
import type * as deviceImports from "../deviceImports.js";
import type * as feedCache from "../feedCache.js";
import type * as feedEpisodes from "../feedEpisodes.js";
import type * as feedback from "../feedback.js";
import type * as feedbackRules from "../feedbackRules.js";
import type * as http from "../http.js";
import type * as insightSearch from "../insightSearch.js";
import type * as insightVisibility from "../insightVisibility.js";
import type * as insights from "../insights.js";
import type * as journalCleanup from "../journalCleanup.js";
import type * as journalMigration from "../journalMigration.js";
import type * as markValidators from "../markValidators.js";
import type * as nativeAuth from "../nativeAuth.js";
import type * as nativeAuthRules from "../nativeAuthRules.js";
import type * as nativeSignIn from "../nativeSignIn.js";
import type * as nativeSignInPlugin from "../nativeSignInPlugin.js";
import type * as nativeSync from "../nativeSync.js";
import type * as noteFolders from "../noteFolders.js";
import type * as noteJournal from "../noteJournal.js";
import type * as noteLibrary from "../noteLibrary.js";
import type * as noteScriptureLinks from "../noteScriptureLinks.js";
import type * as noteSearch from "../noteSearch.js";
import type * as ownership from "../ownership.js";
import type * as preferences from "../preferences.js";
import type * as readingPlans from "../readingPlans.js";
import type * as readingProgress from "../readingProgress.js";
import type * as resources from "../resources.js";
import type * as social from "../social.js";
import type * as testerSignupRules from "../testerSignupRules.js";
import type * as testerSignups from "../testerSignups.js";
import type * as users from "../users.js";
import type * as utils from "../utils.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accountDeletion: typeof accountDeletion;
  annotationRules: typeof annotationRules;
  annotations: typeof annotations;
  auth: typeof auth;
  authEmail: typeof authEmail;
  authEnvironment: typeof authEnvironment;
  authMigration: typeof authMigration;
  authProxy: typeof authProxy;
  authRateLimit: typeof authRateLimit;
  cache: typeof cache;
  chapterGuideBudget: typeof chapterGuideBudget;
  chapterGuideContent: typeof chapterGuideContent;
  chapterGuideEvidence: typeof chapterGuideEvidence;
  chapterGuideProviders: typeof chapterGuideProviders;
  chapterGuideValidators: typeof chapterGuideValidators;
  chapterGuideWorker: typeof chapterGuideWorker;
  chapterGuides: typeof chapterGuides;
  chapterInsights: typeof chapterInsights;
  crons: typeof crons;
  deviceImports: typeof deviceImports;
  feedCache: typeof feedCache;
  feedEpisodes: typeof feedEpisodes;
  feedback: typeof feedback;
  feedbackRules: typeof feedbackRules;
  http: typeof http;
  insightSearch: typeof insightSearch;
  insightVisibility: typeof insightVisibility;
  insights: typeof insights;
  journalCleanup: typeof journalCleanup;
  journalMigration: typeof journalMigration;
  markValidators: typeof markValidators;
  nativeAuth: typeof nativeAuth;
  nativeAuthRules: typeof nativeAuthRules;
  nativeSignIn: typeof nativeSignIn;
  nativeSignInPlugin: typeof nativeSignInPlugin;
  nativeSync: typeof nativeSync;
  noteFolders: typeof noteFolders;
  noteJournal: typeof noteJournal;
  noteLibrary: typeof noteLibrary;
  noteScriptureLinks: typeof noteScriptureLinks;
  noteSearch: typeof noteSearch;
  ownership: typeof ownership;
  preferences: typeof preferences;
  readingPlans: typeof readingPlans;
  readingProgress: typeof readingProgress;
  resources: typeof resources;
  social: typeof social;
  testerSignupRules: typeof testerSignupRules;
  testerSignups: typeof testerSignups;
  users: typeof users;
  utils: typeof utils;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};

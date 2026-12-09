// GENERATED. DO NOT EDIT.
// Source: spec/google/calendar.json (acl), verified by provenance.json
// Run: pnpm generate

import * as v from "valibot"
import type * as T from "./types.js"

export const CalendarAcl: v.GenericSchema<unknown, T.CalendarAcl> = v.looseObject({
  nextPageToken: v.optional(v.string()),
  nextSyncToken: v.optional(v.string()),
  etag: v.optional(v.string()),
  items: v.optional(v.array(v.lazy(() => CalendarAclRule))),
  kind: v.optional(v.string()),
})

export const CalendarAclRule: v.GenericSchema<unknown, T.CalendarAclRule> = v.looseObject({
  etag: v.optional(v.string()),
  kind: v.optional(v.string()),
  id: v.optional(v.string()),
  role: v.optional(v.string()),
  scope: v.optional(
    v.looseObject({
      type: v.optional(v.string()),
      value: v.optional(v.string()),
    }),
  ),
})

export const schemas = {
  CalendarAcl,
  CalendarAclRule,
} as const

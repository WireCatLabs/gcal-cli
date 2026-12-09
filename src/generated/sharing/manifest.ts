// GENERATED. DO NOT EDIT.
// Source: spec/google/calendar.json (acl), verified by provenance.json
// Run: pnpm generate

import type { ManifestOperation, SecurityScheme } from "@wirecat/cli-base/codegen/runtime"

export const operations: readonly ManifestOperation[] = [
  {
    id: "calendar.acl.delete",
    command: "calendar-acl-delete",
    binding: {
      kind: "http",
      method: "DELETE",
      path: "calendars/{calendarId}/acl/{ruleId}",
    },
    effect: "destructive",
    summary: "Deletes an access control rule.",
    description: "Deletes an access control rule.",
    tags: ["calendar"],
    security: [
      {
        oauth2: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.acls"],
      },
    ],
    parameters: [
      {
        name: "alt",
        in: "query",
        required: false,
        description: "Data format for the response.",
        schema: {
          description: "Data format for the response.",
          default: "json",
          type: "string",
          enum: ["json"],
        },
      },
      {
        name: "fields",
        in: "query",
        required: false,
        description: "Selector specifying which fields to include in a partial response.",
        schema: {
          description: "Selector specifying which fields to include in a partial response.",
          type: "string",
        },
      },
      {
        name: "userIp",
        in: "query",
        required: false,
        description: "Deprecated. Please use quotaUser instead.",
        schema: {
          description: "Deprecated. Please use quotaUser instead.",
          type: "string",
        },
      },
      {
        name: "prettyPrint",
        in: "query",
        required: false,
        description: "Returns response with indentations and line breaks.",
        schema: {
          description: "Returns response with indentations and line breaks.",
          default: "true",
          type: "boolean",
        },
      },
      {
        name: "quotaUser",
        in: "query",
        required: false,
        description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
        schema: {
          description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
          type: "string",
        },
      },
      {
        name: "ruleId",
        in: "path",
        required: true,
        description: "ACL rule identifier.",
        schema: {
          description: "ACL rule identifier.",
          type: "string",
        },
      },
      {
        name: "calendarId",
        in: "path",
        required: true,
        description:
          'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
        schema: {
          description:
            'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
          type: "string",
        },
      },
    ],
  },
  {
    id: "calendar.acl.insert",
    command: "calendar-acl-insert",
    binding: {
      kind: "http",
      method: "POST",
      path: "calendars/{calendarId}/acl",
    },
    effect: "write",
    summary: "Creates an access control rule.",
    description: "Creates an access control rule.",
    tags: ["calendar"],
    security: [
      {
        oauth2: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.acls"],
      },
    ],
    parameters: [
      {
        name: "alt",
        in: "query",
        required: false,
        description: "Data format for the response.",
        schema: {
          description: "Data format for the response.",
          default: "json",
          type: "string",
          enum: ["json"],
        },
      },
      {
        name: "fields",
        in: "query",
        required: false,
        description: "Selector specifying which fields to include in a partial response.",
        schema: {
          description: "Selector specifying which fields to include in a partial response.",
          type: "string",
        },
      },
      {
        name: "userIp",
        in: "query",
        required: false,
        description: "Deprecated. Please use quotaUser instead.",
        schema: {
          description: "Deprecated. Please use quotaUser instead.",
          type: "string",
        },
      },
      {
        name: "prettyPrint",
        in: "query",
        required: false,
        description: "Returns response with indentations and line breaks.",
        schema: {
          description: "Returns response with indentations and line breaks.",
          default: "true",
          type: "boolean",
        },
      },
      {
        name: "quotaUser",
        in: "query",
        required: false,
        description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
        schema: {
          description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
          type: "string",
        },
      },
      {
        name: "sendNotifications",
        in: "query",
        required: false,
        description: "Whether to send notifications about the calendar sharing change. Optional. The default is True.",
        schema: {
          description:
            "Whether to send notifications about the calendar sharing change. Optional. The default is True.",
          type: "boolean",
        },
      },
      {
        name: "calendarId",
        in: "path",
        required: true,
        description:
          'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
        schema: {
          description:
            'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
          type: "string",
        },
      },
    ],
    request: {
      required: false,
      confidence: "contract",
      schema: "CalendarAclRule",
    },
    response: {
      confidence: "contract",
      schema: "CalendarAclRule",
    },
  },
  {
    id: "calendar.acl.list",
    command: "calendar-acl-list",
    binding: {
      kind: "http",
      method: "GET",
      path: "calendars/{calendarId}/acl",
    },
    effect: "read",
    summary: "Returns the rules in the access control list for the calendar.",
    description: "Returns the rules in the access control list for the calendar.",
    tags: ["calendar"],
    security: [
      {
        oauth2: [
          "https://www.googleapis.com/auth/calendar",
          "https://www.googleapis.com/auth/calendar.acls",
          "https://www.googleapis.com/auth/calendar.acls.readonly",
        ],
      },
    ],
    parameters: [
      {
        name: "alt",
        in: "query",
        required: false,
        description: "Data format for the response.",
        schema: {
          description: "Data format for the response.",
          default: "json",
          type: "string",
          enum: ["json"],
        },
      },
      {
        name: "fields",
        in: "query",
        required: false,
        description: "Selector specifying which fields to include in a partial response.",
        schema: {
          description: "Selector specifying which fields to include in a partial response.",
          type: "string",
        },
      },
      {
        name: "userIp",
        in: "query",
        required: false,
        description: "Deprecated. Please use quotaUser instead.",
        schema: {
          description: "Deprecated. Please use quotaUser instead.",
          type: "string",
        },
      },
      {
        name: "prettyPrint",
        in: "query",
        required: false,
        description: "Returns response with indentations and line breaks.",
        schema: {
          description: "Returns response with indentations and line breaks.",
          default: "true",
          type: "boolean",
        },
      },
      {
        name: "quotaUser",
        in: "query",
        required: false,
        description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
        schema: {
          description: "An opaque string that represents a user for quota purposes. Must not exceed 40 characters.",
          type: "string",
        },
      },
      {
        name: "maxResults",
        in: "query",
        required: false,
        description:
          "Maximum number of entries returned on one result page. By default the value is 100 entries. The page size can never be larger than 250 entries. Optional.",
        schema: {
          description:
            "Maximum number of entries returned on one result page. By default the value is 100 entries. The page size can never be larger than 250 entries. Optional.",
          type: "integer",
          format: "int32",
          minimum: 1,
        },
      },
      {
        name: "showDeleted",
        in: "query",
        required: false,
        description:
          'Whether to include deleted ACLs in the result. Deleted ACLs are represented by role equal to "none". Deleted ACLs will always be included if syncToken is provided. Optional. The default is False.',
        schema: {
          description:
            'Whether to include deleted ACLs in the result. Deleted ACLs are represented by role equal to "none". Deleted ACLs will always be included if syncToken is provided. Optional. The default is False.',
          type: "boolean",
        },
      },
      {
        name: "calendarId",
        in: "path",
        required: true,
        description:
          'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
        schema: {
          description:
            'Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.',
          type: "string",
        },
      },
      {
        name: "syncToken",
        in: "query",
        required: false,
        description:
          "Token obtained from the nextSyncToken field returned on the last page of results from the previous list request. It makes the result of this list request contain only entries that have changed since then. All entries deleted since the previous list request will always be in the result set and it is not allowed to set showDeleted to False.\nIf the syncToken expires, the server will respond with a 410 GONE response code and the client should clear its storage and perform a full synchronization without any syncToken.\nLearn more about incremental synchronization.\nOptional. The default is to return all entries.",
        schema: {
          description:
            "Token obtained from the nextSyncToken field returned on the last page of results from the previous list request. It makes the result of this list request contain only entries that have changed since then. All entries deleted since the previous list request will always be in the result set and it is not allowed to set showDeleted to False.\nIf the syncToken expires, the server will respond with a 410 GONE response code and the client should clear its storage and perform a full synchronization without any syncToken.\nLearn more about incremental synchronization.\nOptional. The default is to return all entries.",
          type: "string",
        },
      },
      {
        name: "pageToken",
        in: "query",
        required: false,
        description: "Token specifying which result page to return. Optional.",
        schema: {
          description: "Token specifying which result page to return. Optional.",
          type: "string",
        },
      },
    ],
    response: {
      confidence: "contract",
      schema: "CalendarAcl",
    },
  },
]

export const securitySchemes: Readonly<Record<string, SecurityScheme>> = {
  oauth2: {
    type: "oauth2",
    flows: {
      authorizationCode: {
        scopes: {
          "https://www.googleapis.com/auth/calendar.calendars":
            "See and change the properties of Google calendars you have access to, and create secondary calendars",
          "https://www.googleapis.com/auth/calendar.acls.readonly":
            "See the sharing permissions of Google calendars you own",
          "https://www.googleapis.com/auth/calendar.settings": "View and edit your Calendar settings",
          "https://www.googleapis.com/auth/calendar.settings.readonly": "View your Calendar settings",
          "https://www.googleapis.com/auth/calendar.events.owned.readonly":
            "See the events on Google calendars you own",
          "https://www.googleapis.com/auth/calendar.calendars.readonly":
            "See the title, description, default time zone, and other properties of Google calendars you have access to",
          "https://www.googleapis.com/auth/calendar.calendarlist":
            "See, add, and remove Google calendars you’re subscribed to",
          "https://www.googleapis.com/auth/calendar.readonly":
            "See and download any calendar you can access using your Google Calendar",
          "https://www.googleapis.com/auth/calendar.app.created":
            "Make secondary Google calendars, and see, create, change, and delete events on them",
          "https://www.googleapis.com/auth/calendar.acls":
            "See and change the sharing permissions of Google calendars you own",
          "https://www.googleapis.com/auth/calendar.calendarlist.readonly":
            "See the list of Google calendars you’re subscribed to",
          "https://www.googleapis.com/auth/calendar.events.owned":
            "See, create, change, and delete events on Google calendars you own",
          "https://www.googleapis.com/auth/calendar.events.public.readonly": "See the events on public calendars",
          "https://www.googleapis.com/auth/calendar.events": "View and edit events on all your calendars",
          "https://www.googleapis.com/auth/calendar.freebusy": "View your availability in your calendars",
          "https://www.googleapis.com/auth/calendar.events.readonly": "View events on all your calendars",
          "https://www.googleapis.com/auth/calendar.events.freebusy":
            "See the availability on Google calendars you have access to",
          "https://www.googleapis.com/auth/calendar":
            "See, edit, share, and permanently delete all the calendars you can access using Google Calendar",
        },
      },
    },
  },
}

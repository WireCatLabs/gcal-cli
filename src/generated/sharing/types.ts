// GENERATED. DO NOT EDIT.
// Source: spec/google/calendar.json (acl), verified by provenance.json
// Run: pnpm generate

export type CalendarAcl = {
  /** Token used to access the next page of this result. Omitted if no further results are available, in which case nextSyncToken is provided. */
  nextPageToken?: string
  /** Token used at a later point in time to retrieve only the entries that have changed since this result was returned. Omitted if further results are available, in which case nextPageToken is provided. */
  nextSyncToken?: string
  /** ETag of the collection. */
  etag?: string
  /** List of rules on the access control list. */
  items?: Array<CalendarAclRule>
  /** Type of the collection ("calendar#acl"). */
  kind?: string
}

export type CalendarAclRule = {
  /** ETag of the resource. */
  etag?: string
  /** Type of the resource ("calendar#aclRule"). */
  kind?: string
  /** Identifier of the Access Control List (ACL) rule. See Sharing calendars. */
  id?: string
  /** The role assigned to the scope. Possible values are: - "none" - Provides no access. - "freeBusyReader" - Provides read access to free/busy information. - "reader" - Provides read access to the calendar. Private events will appear to users with reader access, but event details will be hidden. - "writerWithoutPrivateAccess" - Provides read and write access to the calendar. Private events will appear to users with writerWithoutPrivateAccess access, but event details will be hidden. - "writer" - Provides read and write access to the calendar. Private events will appear to users with writer access, and event details will be visible. Provides read access to the calendar's ACLs. - "owner" - Provides manager access to the calendar. This role has all of the permissions of the writer role with the additional ability to modify access levels of other users. Important: the owner role is different from the calendar's data owner. A calendar has a single data owner, but can have multiple users with owner role. */
  role?: string
  /** The extent to which calendar access is granted by this ACL rule. */
  scope?: {
    /** The type of the scope. Possible values are: - "default" - The public scope. This is the default value. - "user" - Limits the scope to a single user. - "group" - Limits the scope to a group. - "domain" - Limits the scope to a domain. Note: The permissions granted to the "default", or public, scope apply to any user, authenticated or not. */
    type?: string
    /** The email address of a user or group, or the name of a domain, depending on the scope type. Omitted for type "default". */
    value?: string
  }
}

/** What each operation answers, by its id. */
export interface Responses {
  "calendar.acl.delete": unknown
  "calendar.acl.insert": CalendarAclRule
  "calendar.acl.list": CalendarAcl
}

export const metadata = {
  scopes: {
    "calendar.acl.list": [
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.acls",
      "https://www.googleapis.com/auth/calendar.acls.readonly",
    ],
    "calendar.acl.insert": [
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.acls",
    ],
    "calendar.acl.delete": [
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.acls",
    ],
  },
  omissions: [],
  services: {
    calendar: {
      rootUrl: "https://www.googleapis.com/",
      servicePath: "calendar/v3/",
    },
  },
}

export const USER_ROLES = {
  ADMIN: 'admin',
  PUBLISHER: 'publisher',
  SUBSCRIBER: 'subscriber',
  MODERATOR: 'moderator',
  GUEST: 'guest',
  USER: 'user',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

/** Whether the role takes part in the meeting, unlike guests and observers: they may record on the server and use external streams */
export const isParticipantRole = (role: string): boolean =>
  role === USER_ROLES.ADMIN || role === USER_ROLES.MODERATOR || role === USER_ROLES.PUBLISHER;

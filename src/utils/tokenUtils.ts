import { jwtDecode } from 'jwt-decode';
import { USER_ROLES } from '../constants/userRoles';
import { getUrlParameter, isConfigServiceAvailable } from './utils.tsx';
import { isNull } from 'lodash';

// Types

export const getToken = (): string => {
  let token = getUrlParameter('token');
  if (isNull(token)) {
    token = '';
  }
  return token as string;
};

/**
 * Whether to offer external streams. The config service allows them only with a claim in the
 * conference token (hosts in MEETINGS_HOST_EMAILS); without the service, any host may use them.
 */
export const canUseExternalStreams = (token: string | null, role: string): boolean => {
  if (!isConfigServiceAvailable()) return role === USER_ROLES.ADMIN;
  try {
    return jwtDecode<{ externalStreams?: boolean }>(token ?? '').externalStreams === true;
  } catch {
    return false;
  }
};

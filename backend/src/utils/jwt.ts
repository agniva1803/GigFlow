import jwt from 'jsonwebtoken';
import { JwtPayload, UserRole } from '../types';
import { getConfig } from '../config/env';

/** Pinned on both sign and verify so an `alg: none` / algorithm-swap token is rejected. */
export const JWT_ALGORITHM = 'HS256' as const;

export const generateToken = (id: string, role: UserRole): string => {
  const cfg = getConfig();
  return jwt.sign({ id, role } as JwtPayload, cfg.jwtSecret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: cfg.jwtExpiresIn,
  } as jwt.SignOptions);
};

export const verifyToken = (token: string): JwtPayload =>
  jwt.verify(token, getConfig().jwtSecret, { algorithms: [JWT_ALGORITHM] }) as JwtPayload;

export type TUserRole = 'user' | 'admin';

export type TUserConfig = Record<string, unknown>;

export type TUserDb = {
  id: number;
  username: string;
  password_hash: string;
  role: TUserRole;
  baby_id: number | null;
  config: string; // JSON string
  name: string;
  created_at: string;
};

export type TUser = {
  id: number;
  username: string;
  name: string;
  role: TUserRole;
  babyId: number | null;
  config: TUserConfig;
  createdAt: string;
};

export type TBabyDb = {
  id: number;
  name: string;
  created_at: string;
  milk_green_minutes: number;
  milk_yellow_minutes: number;
  date_of_birth: string | null;
  sex: TBabySex | null;
  birth_weight_g: number | null;
  gestational_weeks: number | null;
  gestational_days: number | null;
};

export type TBabySex = 'girl' | 'boy';

/** Facts about the baby, all optional. Gestational age is the age at birth (weeks + days), e.g. 40+0 at term. */
export type TBabyProfile = {
  dateOfBirth: string | null;
  sex: TBabySex | null;
  birthWeightGrams: number | null;
  gestationalWeeks: number | null;
  gestationalDays: number | null;
};

/** Minutes since last milk: < greenMinutes = green, < yellowMinutes = yellow, otherwise default colour (defaults 90 / 120). */
export type TMilkColorSettings = {
  greenMinutes: number;
  yellowMinutes: number;
};

export type TBaby = {
  id: number;
  name: string;
  createdAt: string;
  milkColors: TMilkColorSettings;
};

export type TRefreshTokenDb = {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: string;
  created_at: string;
};

export type TLoginRequest = {
  username: string;
  password: string;
};

export type TLoginResponse = {
  accessToken: string;
  refreshToken: string;
  user: TUser;
};

export type TRefreshResponse = {
  accessToken: string;
  refreshToken: string;
};

export type TJwtPayload = {
  sub: number;
  username: string;
  role: TUserRole;
  babyId: number | null;
  /** Epoch seconds of the user's original /auth/login call. Preserved (not
   * refreshed) across token refreshes — only a real login resets it. Used to
   * gate sensitive actions (e.g. purge) that require a recent explicit login. */
  authTime: number;
};

export type TAdminCreateUser = {
  username: string;
  password: string;
  role: TUserRole;
  babyId?: number | null;
};

export type TUpdateMeRequest = {
  name?: string;
  username?: string;
  currentPassword?: string;
  newPassword?: string;
};

export type TAdminUpdateUser = {
  username?: string;
  password?: string;
  babyId?: number | null;
  name?: string;
};

export type TAdminCreateBaby = {
  name: string;
};


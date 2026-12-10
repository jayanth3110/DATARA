import type { UserAccount } from '../types/datara';

export interface PersonalizedGreeting {
  isFirstLogin: boolean;
  isDemoAccount: boolean;
  periodLabel: 'Morning' | 'Afternoon' | 'Evening';
  headline: string;
  subtitle: string;
  timezone: string;
}

export function resolveTimezone(tz?: string): string {
  const candidate = typeof tz === 'string' && tz.trim() ? tz.trim() : 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getHourInTimezone(date: Date, timezone: string): number {
  const safeTz = resolveTimezone(timezone);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      hour: 'numeric',
      hour12: false,
    }).formatToParts(date);
    const hourStr = parts.find((p) => p.type === 'hour')?.value;
    const parsed = Number(hourStr);
    if (!Number.isNaN(parsed)) {
      return parsed === 24 ? 0 : parsed;
    }
  } catch {
    // Fallback to UTC hour if Intl fails in constrained runtimes
  }
  return date.getUTCHours();
}

export function getTimeOfDayGreeting(hour: number): {
  salutation: 'Good morning' | 'Good afternoon' | 'Good evening';
  periodLabel: 'Morning' | 'Afternoon' | 'Evening';
} {
  if (hour >= 5 && hour < 12) {
    return { salutation: 'Good morning', periodLabel: 'Morning' };
  }
  if (hour >= 12 && hour < 17) {
    return { salutation: 'Good afternoon', periodLabel: 'Afternoon' };
  }
  return { salutation: 'Good evening', periodLabel: 'Evening' };
}

export function buildPersonalizedGreeting(
  user: Pick<UserAccount, 'name' | 'timezone' | 'isFirstLogin' | 'loginCount' | 'isDemoAccount'>,
  now: Date = new Date()
): PersonalizedGreeting {
  const displayName = user.name?.trim() || 'there';
  const timezone = resolveTimezone(user.timezone);
  const hour = getHourInTimezone(now, timezone);
  const { salutation, periodLabel } = getTimeOfDayGreeting(hour);

  if (user.isDemoAccount) {
    return {
      isFirstLogin: false,
      isDemoAccount: true,
      periodLabel,
      timezone,
      headline: 'Demo Workspace — Sample Data',
      subtitle:
        'Exploring preloaded SaaS & E-Commerce sample datasets. Real user workspaces are strictly isolated.',
    };
  }

  const isFirst = Boolean(user.isFirstLogin || (user.loginCount !== undefined && user.loginCount <= 1));

  if (isFirst) {
    return {
      isFirstLogin: true,
      isDemoAccount: false,
      periodLabel,
      timezone,
      headline: `Welcome to Datara, ${displayName}!`,
      subtitle:
        'Your private workspace is ready. Upload your first Excel or CSV file to begin analyzing your data.',
    };
  }

  return {
    isFirstLogin: false,
    isDemoAccount: false,
    periodLabel,
    timezone,
    headline: `${salutation}, ${displayName}!`,
    subtitle: "Welcome back to Datara. Here's what's happening in your workspace.",
  };
}

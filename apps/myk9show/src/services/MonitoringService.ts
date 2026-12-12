/**
 * Monitoring Service for myK9Show
 * Comprehensive application monitoring including performance, errors, and user analytics
 */

import { isBenignResizeObserverLoopError } from './error/ignoredBrowserErrors';
import { logger } from './LoggingService';
import { scrubDeep, scrubUrl } from './error/scrubUrl';

export interface PerformanceMetric {
  name: string;
  value: number;
  unit: string;
  timestamp: number;
  metadata?: Record<string, unknown> | undefined;
}

export interface ErrorMetric {
  message: string;
  stack?: string | undefined;
  component?: string | undefined;
  userId?: string | undefined;
  timestamp: number;
  fingerprint: string;
  metadata?: Record<string, unknown> | undefined;
}

export interface UserMetric {
  event: string;
  userId?: string | undefined;
  sessionId: string;
  timestamp: number;
  properties?: Record<string, unknown> | undefined;
}

const REFERRER_KEY = /^referr?er$/i;

/** Drop referrer fields at any depth: where a visitor came from can be a sign-in link (MYK9-2949). */
function withoutReferrers(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (REFERRER_KEY.test(key)) continue;
    const isPlainObject =
      value !== null &&
      typeof value === 'object' &&
      Object.getPrototypeOf(value) === Object.prototype;
    out[key] = isPlainObject ? withoutReferrers(value as Record<string, unknown>) : value;
  }
  return out;
}

/**
 * Performance Monitor
 */
class PerformanceMonitor {
  private static readonly MAX_METRICS_PER_NAME = 250;
  private observers: PerformanceObserver[] = [];
  private metrics = new Map<string, PerformanceMetric[]>();
  private isInitialized = false;

  constructor() {
    // Only initialize performance monitoring in development or when explicitly enabled
    if (import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERFORMANCE_MONITORING === 'true') {
      this.initialize();
    }
  }

  private initialize(): void {
    if (this.isInitialized) return;
    this.isInitialized = true;
    this.setupPerformanceObservers();
    this.trackWebVitals();
  }

  public enableMonitoring(): void {
    if (!this.isInitialized) {
      this.initialize();
    }
  }

  private setupPerformanceObservers(): void {
    // Navigation timing
    if ('PerformanceObserver' in window) {
      try {
        const navObserver = new PerformanceObserver(list => {
          list.getEntries().forEach(entry => {
            if (entry.entryType === 'navigation') {
              const navEntry = entry as PerformanceNavigationTiming;
              this.recordMetric(
                'navigation.domContentLoaded',
                navEntry.domContentLoadedEventEnd - navEntry.domContentLoadedEventStart,
                'ms',
                {
                  type: navEntry.type,
                  url: navEntry.name,
                }
              );

              this.recordMetric(
                'navigation.load',
                navEntry.loadEventEnd - navEntry.loadEventStart,
                'ms',
                {
                  type: navEntry.type,
                  url: navEntry.name,
                }
              );
            }
          });
        });
        navObserver.observe({ entryTypes: ['navigation'] });
        this.observers.push(navObserver);
      } catch (error) {
        logger.warn('Failed to setup navigation observer', 'monitoring', {
          error: error?.toString(),
        });
      }

      // Resource timing
      try {
        const resourceObserver = new PerformanceObserver(list => {
          list.getEntries().forEach(entry => {
            if (entry.entryType === 'resource') {
              const resourceEntry = entry as PerformanceResourceTiming;
              this.recordMetric('resource.load', resourceEntry.duration, 'ms', {
                name: resourceEntry.name,
                type: this.getResourceType(resourceEntry.name),
                size: resourceEntry.transferSize,
              });
            }
          });
        });
        resourceObserver.observe({ entryTypes: ['resource'] });
        this.observers.push(resourceObserver);
      } catch (error) {
        logger.warn('Failed to setup resource observer', 'monitoring', {
          error: error?.toString(),
        });
      }

      // Long tasks
      try {
        const longTaskObserver = new PerformanceObserver(list => {
          list.getEntries().forEach(entry => {
            if (entry.entryType === 'longtask') {
              this.recordMetric('longtask.duration', entry.duration, 'ms', {
                name: entry.name,
                startTime: entry.startTime,
              });
            }
          });
        });
        longTaskObserver.observe({ entryTypes: ['longtask'] });
        this.observers.push(longTaskObserver);
      } catch (error) {
        logger.warn('Failed to setup long task observer', 'monitoring', {
          error: error?.toString(),
        });
      }
    }
  }

  private trackWebVitals(): void {
    // First Input Delay (FID)
    if ('PerformanceObserver' in window) {
      try {
        const fidObserver = new PerformanceObserver(list => {
          list.getEntries().forEach(entry => {
            if (entry.entryType === 'first-input') {
              const fidEntry = entry as PerformanceEventTiming;
              this.recordMetric(
                'webvitals.fid',
                fidEntry.processingStart - fidEntry.startTime,
                'ms'
              );
            }
          });
        });
        fidObserver.observe({ entryTypes: ['first-input'] });
        this.observers.push(fidObserver);
      } catch (error) {
        logger.warn('Failed to setup FID observer', 'monitoring', { error: error?.toString() });
      }
    }

    // Largest Contentful Paint (LCP)
    if ('PerformanceObserver' in window) {
      try {
        const lcpObserver = new PerformanceObserver(list => {
          const entries = list.getEntries();
          const lastEntry = entries[entries.length - 1] as PerformancePaintTiming;
          if (lastEntry) {
            this.recordMetric('webvitals.lcp', lastEntry.startTime, 'ms', {
              element:
                'element' in lastEntry
                  ? (lastEntry as unknown as { element?: { tagName?: string } }).element?.tagName
                  : undefined,
            });
          }
        });
        lcpObserver.observe({ entryTypes: ['largest-contentful-paint'] });
        this.observers.push(lcpObserver);
      } catch (error) {
        logger.warn('Failed to setup LCP observer', 'monitoring', { error: error?.toString() });
      }
    }

    // Cumulative Layout Shift (CLS) — report once on page hide, not on every shift
    if ('PerformanceObserver' in window) {
      try {
        let clsScore = 0;
        const clsObserver = new PerformanceObserver(list => {
          list.getEntries().forEach(entry => {
            if (
              entry.entryType === 'layout-shift' &&
              !(
                'hadRecentInput' in entry &&
                (entry as unknown as { hadRecentInput: boolean }).hadRecentInput
              )
            ) {
              clsScore += 'value' in entry ? (entry as unknown as { value: number }).value : 0;
            }
          });
        });
        clsObserver.observe({ type: 'layout-shift', buffered: true });
        this.observers.push(clsObserver);

        // Report final CLS only when the page is hidden (standard web-vitals approach)
        const reportCls = () => this.recordMetric('webvitals.cls', clsScore, 'score');
        window.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') reportCls();
        });
        window.addEventListener('pagehide', reportCls, { once: true });
      } catch (error) {
        logger.warn('Failed to setup CLS observer', 'monitoring', { error: error?.toString() });
      }
    }
  }

  private getResourceType(url: string): string {
    if (url.includes('.js')) return 'script';
    if (url.includes('.css')) return 'stylesheet';
    if (url.match(/\.(png|jpg|jpeg|gif|svg|webp)$/)) return 'image';
    if (url.match(/\.(woff|woff2|ttf|eot)$/)) return 'font';
    return 'other';
  }

  recordMetric(
    name: string,
    value: number,
    unit: string,
    metadata?: Record<string, unknown>
  ): void {
    const metric: PerformanceMetric = {
      name,
      value,
      unit,
      timestamp: Date.now(),
      // Navigation and resource entries name the full page or file URL (MYK9-2949).
      metadata: metadata && withoutReferrers(scrubDeep(metadata)),
    };

    if (!this.metrics.has(name)) {
      this.metrics.set(name, []);
    }
    const metricsForName = this.metrics.get(name)!;
    metricsForName.push(metric);
    if (metricsForName.length > PerformanceMonitor.MAX_METRICS_PER_NAME) {
      metricsForName.splice(0, metricsForName.length - PerformanceMonitor.MAX_METRICS_PER_NAME);
    }

    // Log performance issues - only warn for significant issues in development
    // In development, skip logging minor performance issues to reduce console noise
    if (import.meta.env.DEV) {
      // Only log truly significant issues in development (higher thresholds)
      const significantThresholds: Record<string, number> = {
        'webvitals.fid': 200,
        'webvitals.lcp': 4000,
        'webvitals.cls': 0.25,
        'longtask.duration': 200, // Match the long task observer threshold
      };
      const threshold = significantThresholds[name];
      if (threshold && value > threshold) {
        logger.warn(
          `Performance issue detected: ${name} = ${value}${unit}`,
          'performance',
          metric.metadata
        );
      }
    } else if (this.isPerformanceIssue(name, value)) {
      // In production, use standard thresholds
      logger.warn(
        `Performance issue detected: ${name} = ${value}${unit}`,
        'performance',
        metric.metadata
      );
    }

    // Send to external monitoring if configured
    this.sendToExternalMonitoring(metric);
  }

  private isPerformanceIssue(name: string, value: number): boolean {
    const thresholds: Record<string, number> = {
      'webvitals.fid': 100, // 100ms
      'webvitals.lcp': 2500, // 2.5s
      'webvitals.cls': 0.1, // 0.1 score
      'longtask.duration': 50, // 50ms
    };

    return Boolean(thresholds[name] && value > thresholds[name]);
  }

  private sendToExternalMonitoring(metric: PerformanceMetric): void {
    // Send to DataDog, New Relic, or other monitoring services
    if (import.meta.env.VITE_DATADOG_CLIENT_TOKEN && window.DD_RUM) {
      window.DD_RUM.addUserAction(metric.name, {
        value: metric.value,
        unit: metric.unit,
        ...metric.metadata,
      });
    }

    // Send to Google Analytics
    if (window.gtag) {
      window.gtag('event', 'performance_metric', {
        metric_name: metric.name,
        metric_value: metric.value,
        metric_unit: metric.unit,
      });
    }
  }

  getMetrics(name?: string): PerformanceMetric[] {
    if (name) {
      return this.metrics.get(name) || [];
    }
    return Array.from(this.metrics.values()).flat();
  }

  destroy(): void {
    this.observers.forEach(observer => observer.disconnect());
    this.observers = [];
  }
}

/**
 * Error Monitor
 */
class ErrorMonitor {
  private static readonly MAX_ERRORS = 500;
  private errors: ErrorMetric[] = [];

  constructor() {
    this.setupErrorHandlers();
  }

  private setupErrorHandlers(): void {
    // Global error handler
    window.addEventListener('error', event => {
      if (isBenignResizeObserverLoopError(event.message)) return;

      this.recordError({
        message: event.message,
        stack: event.error?.stack,
        component: 'global',
        timestamp: Date.now(),
        fingerprint: this.generateFingerprint(event.message, event.filename),
        metadata: {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
        },
      });
    });

    // Unhandled promise rejection handler
    window.addEventListener('unhandledrejection', event => {
      this.recordError({
        message: `Unhandled Promise Rejection: ${event.reason}`,
        stack: event.reason?.stack,
        component: 'promise',
        timestamp: Date.now(),
        fingerprint: this.generateFingerprint(`promise-${event.reason}`, 'unhandled'),
        metadata: {
          reason: event.reason,
        },
      });
    });
  }

  recordError(error: Omit<ErrorMetric, 'fingerprint'> & { fingerprint?: string }): void {
    const errorMetric: ErrorMetric = {
      ...error,
      fingerprint: error.fingerprint || this.generateFingerprint(error.message, error.component),
    };

    this.errors.push(errorMetric);
    if (this.errors.length > ErrorMonitor.MAX_ERRORS) {
      this.errors.splice(0, this.errors.length - ErrorMonitor.MAX_ERRORS);
    }

    // Log to logging service
    logger.error(errorMetric.message, 'error-monitor', {
      component: errorMetric.component,
      stack: errorMetric.stack,
      ...errorMetric.metadata,
    });

    // Send to external error tracking
    this.sendToExternalErrorTracking(errorMetric);
  }

  private generateFingerprint(message: string, component?: string): string {
    const normalized = message.replace(/\d+/g, 'X').substring(0, 100);
    return `${component || 'unknown'}-${normalized}`;
  }

  private sendToExternalErrorTracking(error: ErrorMetric): void {
    // Send to Sentry
    if (window.Sentry) {
      window.Sentry.captureException(new Error(error.message), {
        tags: {
          component: error.component,
        },
        extra: error.metadata,
        fingerprint: [error.fingerprint],
      });
    }

    // Send to DataDog
    if (window.DD_RUM) {
      window.DD_RUM.addError(new Error(error.message), {
        component: error.component,
        ...error.metadata,
      });
    }
  }

  getErrors(): ErrorMetric[] {
    return [...this.errors];
  }

  getErrorsByFingerprint(): Map<string, ErrorMetric[]> {
    const grouped = new Map<string, ErrorMetric[]>();
    this.errors.forEach(error => {
      if (!grouped.has(error.fingerprint)) {
        grouped.set(error.fingerprint, []);
      }
      grouped.get(error.fingerprint)!.push(error);
    });
    return grouped;
  }
}

/**
 * User Analytics Monitor
 */
class UserAnalyticsMonitor {
  private static readonly MAX_EVENTS = 500;
  private sessionId: string;
  private userId?: string;
  private events: UserMetric[] = [];

  constructor() {
    this.sessionId = this.generateSessionId();
    this.trackPageViews();
  }

  private generateSessionId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private trackPageViews(): void {
    // Track initial page view. No referrer: it can be a sign-in or recovery link (MYK9-2949).
    this.trackPageView();
  }

  trackPageView(): void {
    this.trackEvent('page_view', { title: document.title });
  }

  setUserId(userId: string): void {
    this.userId = userId;
  }

  trackEvent(event: string, properties?: Record<string, unknown>): void {
    // INTENT: analytics and the user-action log see the page's route only, never its query,
    // fragment or referrer, whatever the caller passes (MYK9-2949).
    const callerProperties = properties ? withoutReferrers(scrubDeep(properties)) : {};
    const metric: UserMetric = {
      event,
      userId: this.userId,
      sessionId: this.sessionId,
      timestamp: Date.now(),
      properties: {
        url: scrubUrl(window.location.href),
        userAgent: navigator.userAgent,
        ...callerProperties,
      },
    };

    this.events.push(metric);
    if (this.events.length > UserAnalyticsMonitor.MAX_EVENTS) {
      this.events.splice(0, this.events.length - UserAnalyticsMonitor.MAX_EVENTS);
    }

    // Log user action
    logger.logUserAction(event, String(callerProperties.target ?? 'unknown'), callerProperties);

    // Send to external analytics
    this.sendToExternalAnalytics(metric);
  }

  private sendToExternalAnalytics(metric: UserMetric): void {
    // Send to Google Analytics
    if (window.gtag) {
      window.gtag('event', metric.event, {
        user_id: metric.userId,
        session_id: metric.sessionId,
        ...metric.properties,
      });
    }

    // Send to Mixpanel
    if (window.mixpanel) {
      window.mixpanel.track(metric.event, {
        distinct_id: metric.userId,
        ...metric.properties,
      });
    }

    // Send to custom analytics endpoint
    if (import.meta.env.VITE_ANALYTICS_ENDPOINT) {
      fetch(import.meta.env.VITE_ANALYTICS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metric),
      }).catch(error => {
        logger.warn('Failed to send analytics event', 'analytics', { error: error.toString() });
      });
    }
  }

  getEvents(): UserMetric[] {
    return [...this.events];
  }

  getSessionEvents(): UserMetric[] {
    return this.events.filter(event => event.sessionId === this.sessionId);
  }

  destroy(): void {
    // Page-view navigation is owned by the app router subscription.
  }
}

/**
 * Main Monitoring Service
 */
export class MonitoringService {
  private static instance: MonitoringService;
  private performanceMonitor: PerformanceMonitor;
  private errorMonitor: ErrorMonitor;
  private userAnalyticsMonitor: UserAnalyticsMonitor;

  private constructor() {
    this.performanceMonitor = new PerformanceMonitor();
    this.errorMonitor = new ErrorMonitor();
    this.userAnalyticsMonitor = new UserAnalyticsMonitor();
  }

  static getInstance(): MonitoringService {
    if (!MonitoringService.instance) {
      MonitoringService.instance = new MonitoringService();
    }
    return MonitoringService.instance;
  }

  // Performance monitoring
  recordPerformanceMetric(
    name: string,
    value: number,
    unit: string,
    metadata?: Record<string, unknown>
  ): void {
    this.performanceMonitor.recordMetric(name, value, unit, metadata);
  }

  getPerformanceMetrics(name?: string): PerformanceMetric[] {
    return this.performanceMonitor.getMetrics(name);
  }

  enablePerformanceMonitoring(): void {
    this.performanceMonitor.enableMonitoring();
  }

  // Error monitoring
  recordError(
    message: string,
    component?: string,
    metadata?: Record<string, unknown>,
    error?: Error
  ): void {
    this.errorMonitor.recordError({
      message,
      stack: error?.stack,
      component,
      timestamp: Date.now(),
      fingerprint: this.generateErrorFingerprint(message, component),
      metadata,
    });
  }

  getErrors(): ErrorMetric[] {
    return this.errorMonitor.getErrors();
  }

  getErrorsByFingerprint(): Map<string, ErrorMetric[]> {
    return this.errorMonitor.getErrorsByFingerprint();
  }

  // User analytics
  setUserId(userId: string): void {
    this.userAnalyticsMonitor.setUserId(userId);
    logger.setUserId(userId);
  }

  trackUserEvent(event: string, properties?: Record<string, unknown>): void {
    this.userAnalyticsMonitor.trackEvent(event, properties);
  }

  trackPageView(): void {
    this.userAnalyticsMonitor.trackPageView();
  }

  getUserEvents(): UserMetric[] {
    return this.userAnalyticsMonitor.getEvents();
  }

  getSessionEvents(): UserMetric[] {
    return this.userAnalyticsMonitor.getSessionEvents();
  }

  // Feature usage tracking
  trackFeatureUsage(feature: string, metadata?: Record<string, unknown>): void {
    this.trackUserEvent('feature_used', { feature, ...metadata });
    logger.logFeatureUsage(feature, metadata);
  }

  // API call tracking
  trackApiCall(
    method: string,
    url: string,
    status: number,
    duration: number,
    metadata?: Record<string, unknown>
  ): void {
    this.recordPerformanceMetric('api.response_time', duration, 'ms', {
      method,
      url,
      status,
      ...metadata,
    });

    this.trackUserEvent('api_call', {
      method,
      url,
      status,
      duration,
      ...metadata,
    });

    logger.logApiCall(method, scrubUrl(url), status, duration, metadata);
  }

  // Resource timing
  measureResourceTiming<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const startTime = performance.now();
    return fn().then(
      result => {
        const duration = performance.now() - startTime;
        this.recordPerformanceMetric(`resource.${name}`, duration, 'ms');
        return result;
      },
      error => {
        const duration = performance.now() - startTime;
        this.recordPerformanceMetric(`resource.${name}`, duration, 'ms', { error: true });
        this.recordError(
          `Resource timing error: ${name}`,
          'resource',
          { error: error.toString() },
          error
        );
        throw error;
      }
    );
  }

  // Component performance
  measureComponentRender<T>(componentName: string, fn: () => T): T {
    const startTime = performance.now();
    try {
      const result = fn();
      const duration = performance.now() - startTime;
      this.recordPerformanceMetric(`component.render.${componentName}`, duration, 'ms');
      return result;
    } catch (error) {
      const duration = performance.now() - startTime;
      this.recordPerformanceMetric(`component.render.${componentName}`, duration, 'ms', {
        error: true,
      });
      this.recordError(`Component render error: ${componentName}`, 'component', {}, error as Error);
      throw error;
    }
  }

  private generateErrorFingerprint(message: string, component?: string): string {
    const normalized = message.replace(/\d+/g, 'X').substring(0, 100);
    return `${component || 'unknown'}-${normalized}`;
  }

  // Health check
  getHealthStatus(): {
    performance: { avg: number; p95: number };
    errors: { total: number; recent: number };
    users: { active: number };
  } {
    const performanceMetrics = this.getPerformanceMetrics();
    const errors = this.getErrors();
    const userEvents = this.getUserEvents();

    const recentErrors = errors.filter(
      error => Date.now() - error.timestamp < 5 * 60 * 1000 // Last 5 minutes
    );

    const recentEvents = userEvents.filter(
      event => Date.now() - event.timestamp < 30 * 60 * 1000 // Last 30 minutes
    );

    const activeUsers = new Set(recentEvents.map(e => e.userId).filter(Boolean)).size;

    const performanceTimes = performanceMetrics
      .filter(m => m.unit === 'ms')
      .map(m => m.value)
      .sort((a, b) => a - b);

    const avg =
      performanceTimes.length > 0
        ? performanceTimes.reduce((a, b) => a + b, 0) / performanceTimes.length
        : 0;

    const p95Index = Math.floor(performanceTimes.length * 0.95);
    const p95 = performanceTimes[p95Index] || 0;

    return {
      performance: { avg, p95 },
      errors: { total: errors.length, recent: recentErrors.length },
      users: { active: activeUsers },
    };
  }

  destroy(): void {
    this.performanceMonitor.destroy();
    this.userAnalyticsMonitor.destroy();
  }
}

// Export singleton instance
export const monitoring = MonitoringService.getInstance();

// Global type declarations for external services
declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    mixpanel?: {
      track: (event: string, properties?: Record<string, unknown>) => void;
    };
    DD_RUM?: {
      addUserAction: (name: string, context?: Record<string, unknown>) => void;
      addError: (error: Error, context?: Record<string, unknown>) => void;
    };
    Sentry?: {
      captureException: (error: Error, context?: Record<string, unknown>) => void;
    };
  }
}

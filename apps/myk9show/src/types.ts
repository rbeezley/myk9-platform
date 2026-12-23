export interface Feature {
  icon: React.ReactNode;
  label: string;
  title: string;
  description: string;
}

export interface FAQ {
  question: string;
  answer: string;
}

// User interface is now exported from './types/user-types'.
export type { User } from './types/user-types';

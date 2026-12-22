import React from 'react';
import { Link } from 'react-router-dom';

interface OverviewHeadingProps {
  title: string;
  linkLabel: string;
  linkTo: string;
}

const OverviewHeading: React.FC<OverviewHeadingProps> = ({ title, linkLabel, linkTo }) => (
  <div className="mb-2 flex items-center justify-between gap-3">
    <h2 className="text-lg font-semibold">{title}</h2>
    <Link
      to={linkTo}
      className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
    >
      {linkLabel}
    </Link>
  </div>
);

export default OverviewHeading;

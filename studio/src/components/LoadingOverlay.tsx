import React from 'react';
import { CheckCircle2, Clapperboard, Loader2 } from 'lucide-react';

export interface LoadingStep {
  label: string;
  done?: boolean;
  active?: boolean;
}

interface LoadingOverlayProps {
  open: boolean;
  title: string;
  subtitle?: string;
  steps?: LoadingStep[];
}

export const LoadingOverlay: React.FC<LoadingOverlayProps> = ({
  open,
  title,
  subtitle = 'Please wait while all studio components, media assets, and subtitles finish loading...',
  steps
}) => {
  if (!open) return null;

  return (
    <div className="loading-overlay" role="status" aria-live="polite" aria-busy="true">
      <div className="loading-card">
        <div className="loading-header">
          <div className="loading-badge">
            <Clapperboard size={20} />
          </div>
          <div className="loading-spinner-wrap">
            <Loader2 size={18} className="studio-spin" />
          </div>
        </div>

        <h3 className="loading-title">{title}</h3>
        <p className="loading-subtitle">{subtitle}</p>

        <div className="progress-bar" aria-hidden="true">
          <div className="progress-fill loading-indeterminate" />
        </div>

        {steps && steps.length > 0 && (
          <ul className="loading-steps">
            {steps.map((step, idx) => (
              <li
                key={idx}
                className={`loading-step ${step.done ? 'is-done' : step.active ? 'is-active' : ''}`}
              >
                {step.done ? (
                  <CheckCircle2 size={14} color="#34d399" />
                ) : (
                  <Loader2 size={14} className={step.active ? 'studio-spin' : ''} style={{ opacity: step.active ? 1 : 0.35 }} />
                )}
                <span>{step.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

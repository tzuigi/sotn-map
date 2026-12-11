import { Castle, RefreshCw } from 'lucide-react';

interface LoadingScreenProps {
  error?: string | null;
  onRetry?: () => void;
}

export function LoadingScreen({ error, onRetry }: LoadingScreenProps) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-crest">
        <Castle size={30} />
      </div>
      <div className="loading-title">CASTLEVANIA: SOTN ULTIMATE</div>
      <div className="loading-subtitle">
        {error ? 'The castle data could not be loaded.' : 'Loading the 211.8% castle…'}
      </div>

      {error ? (
        <>
          <div className="loading-error">{error}</div>
          {onRetry && (
            <button type="button" className="btn-gold loading-retry" onClick={onRetry}>
              <RefreshCw size={16} />
              Retry
            </button>
          )}
        </>
      ) : (
        <div className="loading-grid" aria-hidden="true">
          {Array.from({ length: 48 }, (_, i) => (
            <span key={i} style={{ animationDelay: `${(i % 12) * 60}ms` }} />
          ))}
        </div>
      )}
    </div>
  );
}

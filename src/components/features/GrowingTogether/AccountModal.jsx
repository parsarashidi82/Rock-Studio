import { useModalA11y } from "./useModalA11y";

/**
 * پنجره مدیریت حساب کاربری در صفحه Growing Together.
 */
export default function AccountModal({ user, myTree, onEditTree, onLogout, onClose }) {
  const dialogRef = useModalA11y(onClose);

  return (
    <div className="gt-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="gt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gt-account-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="gt-account-title">{user.username}</h2>
        {user.email && (
          <div className="gt-muted" style={{ fontSize: 12 }}>
            {user.email}
          </div>
        )}
        <div className="gt-muted" style={{ fontSize: 13 }}>
          Your island and tree stay in the shared galaxy after you sign out.
        </div>
        <button
          type="button"
          className="gt-btn gt-btn-primary"
          onClick={() => {
            onClose();
            onEditTree();
          }}
        >
          {myTree ? "Edit my tree" : "Plant my tree"}
        </button>
        <button type="button" className="gt-btn" onClick={onLogout}>
          Sign out
        </button>
        <button type="button" className="gt-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

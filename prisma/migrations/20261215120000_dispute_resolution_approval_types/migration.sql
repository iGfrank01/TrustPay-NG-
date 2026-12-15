-- Adds dedicated ApprovalActionType values for the three dispute-resolution
-- admin actions, which previously had no dual-approval gating at all
-- (role check only). Kept distinct from FORCE_RELEASE/FORCE_REFUND so the
-- audit trail (AdminAuditLog.action / FinancialApproval.actionType) reads
-- the same whether a resolution executed immediately or via dual approval.
ALTER TYPE "ApprovalActionType" ADD VALUE 'RESOLVE_DISPUTE_POD_PROTECTION';
ALTER TYPE "ApprovalActionType" ADD VALUE 'RESOLVE_DISPUTE_RELEASE_TO_SELLER';
ALTER TYPE "ApprovalActionType" ADD VALUE 'RESOLVE_DISPUTE_REFUND_BUYER';

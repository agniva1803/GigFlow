import { Types } from 'mongoose';
import { leadAccess, visibilityFilter, Actor } from '../policies/leadAccess';

const id = () => new Types.ObjectId();
const admin: Actor = { id: id().toString(), role: 'admin' };
const owner: Actor = { id: id().toString(), role: 'sales' };
const assignee: Actor = { id: id().toString(), role: 'sales' };
const stranger: Actor = { id: id().toString(), role: 'sales' };

const lead = (over: Record<string, unknown> = {}) => ({
  createdBy: new Types.ObjectId(owner.id),
  assignedTo: new Types.ObjectId(assignee.id) as Types.ObjectId | null,
  deletedAt: null as Date | null,
  ...over,
});
const trashed = () => lead({ deletedAt: new Date() });

describe('leadAccess policy', () => {
  describe('canView', () => {
    it.each([
      ['admin', admin, true],
      ['creator', owner, true],
      ['assignee', assignee, true],
      ['unrelated sales rep', stranger, false],
    ])('live lead: %s -> %s', (_n, actor, expected) => {
      expect(leadAccess.canView(actor, lead())).toBe(expected);
    });

    it('trashed lead: only admin and creator can see it, not the assignee', () => {
      expect(leadAccess.canView(admin, trashed())).toBe(true);
      expect(leadAccess.canView(owner, trashed())).toBe(true);
      expect(leadAccess.canView(assignee, trashed())).toBe(false);
      expect(leadAccess.canView(stranger, trashed())).toBe(false);
    });

    it('works when assignedTo is a populated document', () => {
      expect(leadAccess.canView(assignee, lead({ assignedTo: { _id: new Types.ObjectId(assignee.id) } }))).toBe(true);
    });
  });

  describe('canEdit', () => {
    it('admin, creator and assignee may edit; strangers may not', () => {
      expect(leadAccess.canEdit(admin, lead())).toBe(true);
      expect(leadAccess.canEdit(owner, lead())).toBe(true);
      expect(leadAccess.canEdit(assignee, lead())).toBe(true);
      expect(leadAccess.canEdit(stranger, lead())).toBe(false);
    });
  });

  describe('canDelete / canRestore', () => {
    it('only admin and creator; an assignee is not an owner', () => {
      for (const fn of [leadAccess.canDelete, leadAccess.canRestore]) {
        expect(fn(admin, lead())).toBe(true);
        expect(fn(owner, lead())).toBe(true);
        expect(fn(assignee, lead())).toBe(false);
        expect(fn(stranger, lead())).toBe(false);
      }
    });
  });

  describe('canAssign', () => {
    it('admin can assign anyone, or unassign', () => {
      expect(leadAccess.canAssign(admin, lead(), stranger.id)).toBe(true);
      expect(leadAccess.canAssign(admin, lead(), null)).toBe(true);
    });
    it('sales can assign only themselves', () => {
      expect(leadAccess.canAssign(owner, lead({ assignedTo: null }), owner.id)).toBe(true);
      expect(leadAccess.canAssign(owner, lead({ assignedTo: null }), stranger.id)).toBe(false);
    });
    it('sales can release a lead that is unassigned or assigned to themselves, but not one assigned to someone else', () => {
      expect(leadAccess.canAssign(owner, lead({ assignedTo: null }), null)).toBe(true);
      expect(leadAccess.canAssign(assignee, lead(), null)).toBe(true);
      expect(leadAccess.canAssign(owner, lead(), null)).toBe(false);
    });
    it('on create (no lead yet) a sales rep can only self-assign', () => {
      expect(leadAccess.canAssign(owner, null, owner.id)).toBe(true);
      expect(leadAccess.canAssign(owner, null, stranger.id)).toBe(false);
    });
  });

  describe('visibilityFilter', () => {
    it('admin: just the deleted clause', () => {
      expect(visibilityFilter(admin)).toEqual({ deletedAt: null });
    });
    it('sales: created-by OR assigned-to, using real ObjectIds', () => {
      const f = visibilityFilter(owner) as { $or: Record<string, unknown>[]; deletedAt: unknown };
      expect(f.deletedAt).toBeNull();
      expect(f.$or).toHaveLength(2);
      for (const clause of f.$or) {
        const v = Object.values(clause)[0];
        expect(v).toBeInstanceOf(Types.ObjectId);
        expect(String(v)).toBe(owner.id);
      }
    });
    it("trash: sales only see leads they created", () => {
      const f = visibilityFilter(owner, 'only') as Record<string, unknown>;
      expect(String(f.createdBy)).toBe(owner.id);
      expect(f.$or).toBeUndefined();
    });
  });
});

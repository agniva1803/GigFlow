import { body } from 'express-validator';
import { STAGE_KEY_PATTERN } from '../services/stages';

const LEAD_SOURCES = ['Website', 'Instagram', 'Referral'];

export const createLeadValidator = [
  body('name')
    .trim()
    .notEmpty().withMessage('Lead name is required')
    .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters'),

  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Please provide a valid email')
    .normalizeEmail(),

  // Shape here; membership in the configured stages is checked in the controller.
  body('status')
    .optional()
    .isString().withMessage('Status must be a string')
    .matches(STAGE_KEY_PATTERN).withMessage('Status is not a valid stage'),

  body('source')
    .notEmpty().withMessage('Source is required')
    .isIn(LEAD_SOURCES).withMessage(`Source must be one of: ${LEAD_SOURCES.join(', ')}`),

  body('notes')
    .optional()
    .trim()
    .isLength({ max: 500 }).withMessage('Notes cannot exceed 500 characters'),

  // Existence and permission are checked in the controller; this only
  // guarantees the shape. null/'' means "unassign".
  body('assignedTo')
    .optional({ values: 'null' })
    .if((v: unknown) => v !== '')
    .isMongoId().withMessage('assignedTo must be a valid user id'),
];

export const updateLeadValidator = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters'),

  body('email')
    .optional()
    .trim()
    .isEmail().withMessage('Please provide a valid email')
    .normalizeEmail(),

  // Shape here; membership in the configured stages is checked in the controller.
  body('status')
    .optional()
    .isString().withMessage('Status must be a string')
    .matches(STAGE_KEY_PATTERN).withMessage('Status is not a valid stage'),

  body('source')
    .optional()
    .isIn(LEAD_SOURCES).withMessage(`Source must be one of: ${LEAD_SOURCES.join(', ')}`),

  body('notes')
    .optional()
    .trim()
    .isLength({ max: 500 }).withMessage('Notes cannot exceed 500 characters'),

  // Existence and permission are checked in the controller; this only
  // guarantees the shape. null/'' means "unassign".
  body('assignedTo')
    .optional({ values: 'null' })
    .if((v: unknown) => v !== '')
    .isMongoId().withMessage('assignedTo must be a valid user id'),
];

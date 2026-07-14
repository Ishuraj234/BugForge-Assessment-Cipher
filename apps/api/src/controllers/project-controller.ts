import type { Request, Response } from 'express';
import { ProjectModel } from '../models/project.js';
import { projectSchema } from '../validators/schemas.js';
import { respond } from '../utils/api.js';
import { recordActivity } from '../services/activity-service.js';
export const listProjects = async (req: Request, res: Response) =>
  respond(
    res,
    200,
    'Projects retrieved',
    await ProjectModel.find({
      $or: [{ owner: req.user!.id }, { members: req.user!.id }],
      archivedAt: null,
    })
      .populate('owner members', 'name email avatarUrl')
      .sort({ updatedAt: -1 }),
  );
export const createProject = async (req: Request, res: Response) => {
  // BUG (fixed below): no pre-check for a duplicate project `key`.
  // Original code:
  //   const values = projectSchema.parse(req.body);
  //   const project = await ProjectModel.create({
  //     ...values,
  //     owner: req.user!.id,
  //     members: [...new Set([req.user!.id, ...(values.members ?? [])])],
  //   });
  //
  // Why it's a problem: the `key` field has a unique index (see
  // models/project.ts), so if a project with that key already existed, Mongo
  // threw a raw E11000 duplicate-key error that this function didn't catch.
  // That propagated up as an unhandled exception -> generic 500 response ->
  // the frontend just showed "Unable to create project" with no indication
  // of *why*, so a user who reused an existing key (or retried after a
  // failed attempt without noticing the key was already taken) could get
  // stuck retrying the same failing request indefinitely.
  //
  // Fix: check for an existing project with the same key first (same pattern
  // register() already uses for duplicate emails) and return a clear 409
  // with an actionable message instead of letting Mongo's raw error surface.
  const values = projectSchema.parse(req.body);
  const existing = await ProjectModel.exists({ key: values.key });
  if (existing) return respond(res, 409, `Project key "${values.key}" is already in use`);
  const project = await ProjectModel.create({
    ...values,
    owner: req.user!.id,
    members: [...new Set([req.user!.id, ...(values.members ?? [])])],
  });
  await recordActivity(req.user!.id, 'project.created', { project: project.id });
  return respond(res, 201, 'Project created', project);
};
export const getProject = async (req: Request, res: Response) => {
  const project = await ProjectModel.findById(req.params.projectId).populate(
    'owner members',
    'name email avatarUrl',
  );
  return project
    ? respond(res, 200, 'Project retrieved', project)
    : respond(res, 404, 'Project not found');
};
export const updateProject = async (req: Request, res: Response) => {
  const project = await ProjectModel.findOneAndUpdate(
    { _id: req.params.projectId, owner: req.user!.id },
    projectSchema.partial().parse(req.body),
    { new: true, runValidators: true },
  );
  if (project) await recordActivity(req.user!.id, 'project.updated', { project: project.id });
  return project
    ? respond(res, 200, 'Project updated', project)
    : respond(res, 404, 'Project not found');
};
export const deleteProject = async (req: Request, res: Response) => {
  const project = await ProjectModel.findOneAndDelete({
    _id: req.params.projectId,
    owner: req.user!.id,
  });
  if (project) await recordActivity(req.user!.id, 'project.deleted', { project: project.id });
  return project ? respond(res, 200, 'Project deleted') : respond(res, 404, 'Project not found');
};
export const archiveProject = async (req: Request, res: Response) => {
  const project = await ProjectModel.findOneAndUpdate(
    { _id: req.params.projectId, owner: req.user!.id },
    { archivedAt: new Date() },
    { new: true },
  );
  if (project) await recordActivity(req.user!.id, 'project.archived', { project: project.id });
  return project
    ? respond(res, 200, 'Project archived', project)
    : respond(res, 404, 'Project not found');
};

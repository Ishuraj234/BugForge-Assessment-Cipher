'use client';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/services/api';
import { useAuth } from '@/contexts/auth-context';
import type { Project, Task } from '@/types';

const schema = z.object({
  title: z.string().min(1).max(180),
  description: z.string().max(10000).optional(),
  assignToMe: z.boolean().optional(),
});
type FormValues = z.infer<typeof schema>;

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const client = useQueryClient();
  const { user } = useAuth();

  const { data: project } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api<Project>(`/projects/${projectId}`),
  });

  const { data: tasks = [] } = useQuery({
    queryKey: ['project-tasks', projectId],
    queryFn: () => api<Task[]>(`/projects/${projectId}/tasks`),
  });

  // BUG (fixed here): the task-creation form never set an `assignee`, so
  // every task created here defaulted to assignee: null on the backend
  // (see models/task.ts). The "My tasks" page only shows tasks where
  // assignee === the current user (it reads assignedTasks from
  // GET /dashboard), so tasks created from this page were being created
  // successfully but would never appear there - they just silently had no
  // assignee. Added an "Assign to me" checkbox (checked by default) that
  // sends assignee: user._id in the create request.
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { assignToMe: true },
  });

  const create = async (values: FormValues) => {
    try {
      const { assignToMe, ...rest } = values;
      await api(`/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          ...rest,
          ...(assignToMe && user ? { assignee: user._id } : {}),
        }),
      });
      form.reset({ assignToMe: true });
      await client.invalidateQueries({ queryKey: ['project-tasks', projectId] });
    } catch {
      form.setError('root', { message: 'Unable to create task' });
    }
  };

  const updateStatus = async (taskId: string, status: Task['status']) => {
    // BUG (fixed by adding this): PATCH /tasks/:taskId was fully implemented
    // and validated on the backend, but no page anywhere in the frontend
    // ever called it - there was no UI to update a task at all. This adds
    // the minimal version: a status dropdown per task that calls the
    // existing update endpoint.
    await api(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await client.invalidateQueries({ queryKey: ['project-tasks', projectId] });
  };

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-primary">
          {project?.key ?? 'Project'}
        </p>
        <h1 className="mt-1 text-3xl font-semibold">{project?.name ?? 'Loading…'}</h1>
        {project?.description && (
          <p className="mt-2 text-slate-500">{project.description}</p>
        )}
      </div>

      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Add task</h2>
        <form className="grid gap-3 md:grid-cols-3" onSubmit={form.handleSubmit(create)}>
          <Input placeholder="Task title" {...form.register('title')} />
          <Input placeholder="Description (optional)" {...form.register('description')} />
          <Button>Add task</Button>
          <label className="flex items-center gap-2 text-sm text-slate-500 md:col-span-3">
            <input type="checkbox" {...form.register('assignToMe')} />
            Assign to me
          </label>
          {form.formState.errors.root && (
            <p className="text-sm text-red-600 md:col-span-3">
              {form.formState.errors.root.message}
            </p>
          )}
        </form>
      </Card>

      <div className="space-y-3">
        {tasks.map((task) => (
          <Card key={task._id} className="flex items-center justify-between p-4">
            <div>
              <p className="font-medium">{task.title}</p>
              <p className="mt-1 text-xs uppercase tracking-wide text-slate-500">
                {task.priority}
              </p>
            </div>
            <select
              className="rounded-md border bg-background px-2 py-1 text-sm"
              value={task.status}
              onChange={(e) => void updateStatus(task._id, e.target.value as Task['status'])}
            >
              <option value="backlog">Backlog</option>
              <option value="todo">Todo</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
            </select>
          </Card>
        ))}
        {tasks.length === 0 && (
          <p className="text-sm text-slate-500">No tasks in this project yet.</p>
        )}
      </div>
    </div>
  );
}


"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { betaSession } from '@/lib/auth/betaSession';
import { ArrowLeft, UserPlus, Edit3, Trash2, Save, X, Key, Users, Activity, Layers, Network, GitBranch, Database, FileText } from 'lucide-react';
import { SystemHealthDisplay } from '@/components/system-health/SystemHealthDisplay';

interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  password: string;
  onboarded: boolean;
  createdAt: string;
}

export default function AdminPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<User>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUser, setNewUser] = useState<Partial<User>>({
    username: '',
    name: '',
    email: '',
    password: '',
    onboarded: false
  });
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    // Check if user is authenticated
    const user = betaSession.getUser();
    if (!user) {
      router.push('/signin');
      return;
    }
    setCurrentUser(user);

    // Load users from localStorage
    loadUsers();
  }, [router]);

  const loadUsers = () => {
    const betaUsersStr = localStorage.getItem('beta_users');
    if (betaUsersStr) {
      const betaUsers = JSON.parse(betaUsersStr);
      const usersList = Object.values(betaUsers) as User[];
      setUsers(usersList);
    }

    // Note: Default test users removed for security.
    // Users should be created through proper registration with hashed passwords.
  };

  const saveUsers = (updatedUsers: User[]) => {
    const betaUsers: { [key: string]: User } = {};
    updatedUsers.forEach(user => {
      betaUsers[user.username] = user;
    });
    localStorage.setItem('beta_users', JSON.stringify(betaUsers));
    setUsers(updatedUsers);
  };

  const handleEditUser = (user: User) => {
    setEditingUser(user.id);
    setEditForm(user);
  };

  const handleSaveEdit = () => {
    if (!editForm.username || !editForm.password) {
      setMessage('Username and password are required');
      return;
    }

    const updatedUsers = users.map(user =>
      user.id === editingUser
        ? { ...user, ...editForm }
        : user
    );

    saveUsers(updatedUsers);
    setEditingUser(null);
    setEditForm({});
    setMessage('User updated successfully');

    setTimeout(() => setMessage(''), 3000);
  };

  const handleDeleteUser = (userId: string) => {
    if (confirm('Are you sure you want to delete this user?')) {
      const updatedUsers = users.filter(user => user.id !== userId);
      saveUsers(updatedUsers);
      setMessage('User deleted successfully');
      setTimeout(() => setMessage(''), 3000);
    }
  };

  const handleAddUser = () => {
    if (!newUser.username || !newUser.password || !newUser.email) {
      setMessage('Username, email, and password are required');
      return;
    }

    // Check if username already exists
    if (users.find(u => u.username === newUser.username)) {
      setMessage('Username already exists');
      return;
    }

    const user: User = {
      id: `user_${Date.now()}`,
      username: newUser.username!,
      name: newUser.name || newUser.username!,
      email: newUser.email!,
      password: newUser.password!,
      onboarded: newUser.onboarded || false,
      createdAt: new Date().toISOString()
    };

    const updatedUsers = [...users, user];
    saveUsers(updatedUsers);

    setShowAddForm(false);
    setNewUser({
      username: '',
      name: '',
      email: '',
      password: '',
      onboarded: false
    });
    setMessage('User added successfully');
    setTimeout(() => setMessage(''), 3000);
  };

  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    let password = '';
    for (let i = 0; i < 12; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return password;
  };

  if (!currentUser) {
    return <div className="min-h-screen bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center">
      <div className="text-white">Loading...</div>
    </div>;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-800 via-slate-700 to-teal-800">
      {/* Header */}
      <div className="bg-white/10 backdrop-blur-md border-b border-white/20">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <button
              onClick={() => router.push('/maia')}
              className="text-white/70 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-6 h-6" />
            </button>
            <div className="flex items-center space-x-2">
              <Users className="w-6 h-6 text-teal-400" />
              <h1 className="text-2xl font-cinzel text-white">Admin Panel</h1>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <nav className="hidden md:flex items-center space-x-1">
              {[
                { label: 'Monitor', href: '/admin/monitor' },
                { label: 'Writer’s Studio', href: '/admin/writers-studio' },
                { label: 'Astrology Studio', href: '/admin/astrology-studio' },
                { label: 'Marketing Roadmap', href: '/admin/marketing-roadmap' },
                { label: 'Income Model', href: '/admin/income-model' },
                { label: 'Creative Field', href: '/admin/creative-field' },
                { label: 'Platform Pulse', href: '/admin/activity-feed' },
                { label: 'Beta Testers', href: '/admin/beta-testers' },
                { label: 'Opus Pulse', href: '/admin/opus-pulse' },
                { label: 'Analytics', href: '/admin/consciousness-analytics' },
                { label: 'Videos', href: '/admin/library/videos' },
                { label: 'Command Center', href: '/labtools/admin/command-center' },
                { label: 'Platform Overview', href: '/admin/platform-overview' },
                { label: 'Security', href: '/admin/security' },
                { label: 'Content Pipeline', href: '/admin/content-pipeline' },
                { label: 'Agent Monitor', href: '/admin/agent-monitor' },
                { label: 'System Monitor', href: '/admin/monitoring' },
                { label: 'Operations', href: '/admin/ops' },
              ].map(({ label, href }) => (
                <button
                  key={href}
                  onClick={() => router.push(href)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    href === '/admin/monitor'
                      ? 'bg-teal-500/15 text-teal-300 hover:bg-teal-500/25 border border-teal-500/20'
                      : href === '/admin/platform-overview'
                      ? 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
                      : href === '/admin/feedback-inbox'
                      ? 'bg-green-500/10 text-green-300 hover:bg-green-500/20 border border-green-500/20'
                      : href === '/admin/security'
                      ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20'
                      : 'text-white/50 hover:text-white/80 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className="text-white/40 text-sm">
              {currentUser.name}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* Status Message */}
        {message && (
          <div className="mb-6 bg-green-500/20 border border-green-500/30 text-green-200 px-4 py-3 rounded-lg">
            {message}
          </div>
        )}

        {/* System Health Monitoring */}
        <div className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Activity className="w-6 h-6 text-teal-400" />
            <h2 className="text-xl font-cinzel text-white">System Health Monitoring</h2>
          </div>
          <SystemHealthDisplay showDetails={true} className="mb-6" />
        </div>

        {/* Platform Overview */}
        <div className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Layers className="w-6 h-6 text-amber-400" />
            <h2 className="text-xl font-cinzel text-white">Platform Tools</h2>
          </div>
          <div
            onClick={() => router.push('/admin/platform-overview')}
            className="bg-white/10 backdrop-blur-md rounded-lg p-6 border border-white/20 hover:border-amber-500/40 hover:bg-white/[0.12] cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 flex items-center justify-center">
                  <Network className="w-6 h-6 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-lg font-medium text-white group-hover:text-amber-300 transition-colors">Platform Architecture Overview</h3>
                  <p className="text-white/50 text-sm mt-0.5">Interactive map of API routes, data flows, consciousness engine, database tables, and system connections</p>
                </div>
              </div>
              <div className="flex items-center space-x-3 text-white/30">
                <div className="hidden md:flex items-center space-x-4 text-xs">
                  <span className="flex items-center space-x-1"><GitBranch className="w-3.5 h-3.5" /><span>Data Flow</span></span>
                  <span className="flex items-center space-x-1"><Database className="w-3.5 h-3.5" /><span>80+ Tables</span></span>
                  <span className="flex items-center space-x-1"><Layers className="w-3.5 h-3.5" /><span>90+ APIs</span></span>
                </div>
                <ArrowLeft className="w-5 h-5 rotate-180 group-hover:translate-x-1 transition-transform" />
              </div>
            </div>
          </div>
        </div>

        {/* Content Pipeline */}
        <div className="mb-8">
          <div
            onClick={() => router.push('/admin/content-pipeline')}
            className="bg-white/10 backdrop-blur-md rounded-lg p-6 border border-white/20 hover:border-amber-500/40 hover:bg-white/[0.12] cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 flex items-center justify-center">
                  <FileText className="w-6 h-6 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-lg font-medium text-white group-hover:text-amber-300 transition-colors">Content Pipeline</h3>
                  <p className="text-white/50 text-sm mt-0.5">Manuscript → meaning → distribution. Extract, transform, and review authored content.</p>
                </div>
              </div>
              <ArrowLeft className="w-5 h-5 rotate-180 text-white/30 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </div>

        {/* Add User Button */}
        <div className="mb-6 flex justify-between items-center">
          <div>
            <h2 className="text-xl font-cinzel text-white">User Management (this browser only)</h2>
            {/* Truth label (2026-11-30): this panel reads and writes localStorage['beta_users'] in
                this browser. It is NOT the member registry, so its count is not the member count. */}
            <p className="text-xs text-white/50 mt-1">
              Legacy browser-local list. Not the member registry: for members see Beta Testers or Platform Pulse.
            </p>
          </div>
          <button
            onClick={() => setShowAddForm(true)}
            className="bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 rounded-lg flex items-center space-x-2 transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add User</span>
          </button>
        </div>

        {/* Add User Form */}
        {showAddForm && (
          <div className="mb-6 bg-white/10 backdrop-blur-md rounded-lg p-6 border border-white/20">
            <h3 className="text-lg font-cinzel text-white mb-4">Add New User</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm text-white/70 mb-2">Username</label>
                <input
                  type="text"
                  value={newUser.username || ''}
                  onChange={(e) => setNewUser({...newUser, username: e.target.value})}
                  className="w-full px-3 py-2 bg-white/10 border border-white/30 rounded text-white"
                  placeholder="Enter username"
                />
              </div>
              <div>
                <label className="block text-sm text-white/70 mb-2">Name</label>
                <input
                  type="text"
                  value={newUser.name || ''}
                  onChange={(e) => setNewUser({...newUser, name: e.target.value})}
                  className="w-full px-3 py-2 bg-white/10 border border-white/30 rounded text-white"
                  placeholder="Enter display name"
                />
              </div>
              <div>
                <label className="block text-sm text-white/70 mb-2">Email</label>
                <input
                  type="email"
                  value={newUser.email || ''}
                  onChange={(e) => setNewUser({...newUser, email: e.target.value})}
                  className="w-full px-3 py-2 bg-white/10 border border-white/30 rounded text-white"
                  placeholder="Enter email"
                />
              </div>
              <div>
                <label className="block text-sm text-white/70 mb-2">Password</label>
                <div className="flex space-x-2">
                  <input
                    type="text"
                    value={newUser.password || ''}
                    onChange={(e) => setNewUser({...newUser, password: e.target.value})}
                    className="flex-1 px-3 py-2 bg-white/10 border border-white/30 rounded text-white"
                    placeholder="Enter password"
                  />
                  <button
                    onClick={() => setNewUser({...newUser, password: generateRandomPassword()})}
                    className="px-3 py-2 bg-yellow-600 hover:bg-yellow-700 text-white rounded transition-colors"
                    title="Generate random password"
                  >
                    <Key className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
            <div className="flex justify-end space-x-2">
              <button
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAddUser}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded transition-colors"
              >
                Add User
              </button>
            </div>
          </div>
        )}

        {/* Users Table */}
        <div className="bg-white/10 backdrop-blur-md rounded-lg border border-white/20 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-white/5">
                <tr>
                  <th className="text-left px-4 py-3 text-white/70 font-cinzel">Username</th>
                  <th className="text-left px-4 py-3 text-white/70 font-cinzel">Name</th>
                  <th className="text-left px-4 py-3 text-white/70 font-cinzel">Email</th>
                  <th className="text-left px-4 py-3 text-white/70 font-cinzel">Password</th>
                  <th className="text-left px-4 py-3 text-white/70 font-cinzel">Status</th>
                  <th className="text-center px-4 py-3 text-white/70 font-cinzel">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-t border-white/10">
                    <td className="px-4 py-3">
                      {editingUser === user.id ? (
                        <input
                          type="text"
                          value={editForm.username || ''}
                          onChange={(e) => setEditForm({...editForm, username: e.target.value})}
                          className="w-full px-2 py-1 bg-white/10 border border-white/30 rounded text-white text-sm"
                        />
                      ) : (
                        <span className="text-white">{user.username}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {editingUser === user.id ? (
                        <input
                          type="text"
                          value={editForm.name || ''}
                          onChange={(e) => setEditForm({...editForm, name: e.target.value})}
                          className="w-full px-2 py-1 bg-white/10 border border-white/30 rounded text-white text-sm"
                        />
                      ) : (
                        <span className="text-white">{user.name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {editingUser === user.id ? (
                        <input
                          type="email"
                          value={editForm.email || ''}
                          onChange={(e) => setEditForm({...editForm, email: e.target.value})}
                          className="w-full px-2 py-1 bg-white/10 border border-white/30 rounded text-white text-sm"
                        />
                      ) : (
                        <span className="text-white">{user.email}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {editingUser === user.id ? (
                        <div className="flex space-x-1">
                          <input
                            type="text"
                            value={editForm.password || ''}
                            onChange={(e) => setEditForm({...editForm, password: e.target.value})}
                            className="flex-1 px-2 py-1 bg-white/10 border border-white/30 rounded text-white text-sm"
                          />
                          <button
                            onClick={() => setEditForm({...editForm, password: generateRandomPassword()})}
                            className="px-2 py-1 bg-yellow-600 hover:bg-yellow-700 text-white rounded transition-colors"
                            title="Generate random password"
                          >
                            <Key className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-white/70 font-mono">{'•'.repeat(8)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-1 rounded text-xs ${
                        user.onboarded
                          ? 'bg-green-500/20 text-green-300'
                          : 'bg-yellow-500/20 text-yellow-300'
                      }`}>
                        {user.onboarded ? 'Active' : 'Pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center space-x-2">
                        {editingUser === user.id ? (
                          <>
                            <button
                              onClick={handleSaveEdit}
                              className="text-green-400 hover:text-green-300 transition-colors"
                              title="Save changes"
                            >
                              <Save className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setEditingUser(null);
                                setEditForm({});
                              }}
                              className="text-red-400 hover:text-red-300 transition-colors"
                              title="Cancel"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => handleEditUser(user)}
                              className="text-blue-400 hover:text-blue-300 transition-colors"
                              title="Edit user"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteUser(user.id)}
                              className="text-red-400 hover:text-red-300 transition-colors"
                              title="Delete user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-8 bg-white/10 backdrop-blur-md rounded-lg p-6 border border-white/20">
          <h3 className="text-lg font-cinzel text-white mb-4">Quick Actions</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              onClick={() => {
                const password = generateRandomPassword();
                navigator.clipboard.writeText(password);
                setMessage(`Generated password copied to clipboard: ${password}`);
                setTimeout(() => setMessage(''), 5000);
              }}
              className="bg-yellow-600/20 border border-yellow-500/30 text-yellow-200 px-4 py-3 rounded-lg hover:bg-yellow-600/30 transition-colors flex items-center space-x-2"
            >
              <Key className="w-4 h-4" />
              <span>Generate Random Password</span>
            </button>

            <button
              onClick={() => {
                localStorage.removeItem('beta_users');
                loadUsers();
                setMessage('Reset to default users');
                setTimeout(() => setMessage(''), 3000);
              }}
              className="bg-red-600/20 border border-red-500/30 text-red-200 px-4 py-3 rounded-lg hover:bg-red-600/30 transition-colors flex items-center space-x-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Reset to Defaults</span>
            </button>

            <div className="bg-teal-600/20 border border-teal-500/30 text-teal-200 px-4 py-3 rounded-lg flex items-center space-x-2">
              <Users className="w-4 h-4" />
              <span>Browser-local entries: {users.length}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
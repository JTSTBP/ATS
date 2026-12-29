import "./partners-design.css";
import { useState, useEffect } from 'react';
import { Building2, Search, Plus, X, Globe, Linkedin, Mail, Phone, Calendar, Eye, Pencil, Trash2, Columns2, LayoutGrid, Users } from 'lucide-react';
import axios from 'axios';

// import { toast } from 'react-toastify'; // Not used in this component directly anymore if deleteClient handles toast
import { useAuth } from '../../../../context/AuthProvider';
import { useClientsContext, Client } from '../../../../context/ClientsProvider';
import { ClientForm } from './ClientForm';
import { getImageUrl } from '../../../../utils/imageUtils';

import {useBusiness} from "../../../Common/Business";
const ClientDetailsModal = ({ client, onClose, user, onUpdate }: { client: Client, onClose: () => void, user: any, onUpdate?: (client: Client) => void }) => {
    const {owner}=useBusiness();
    if (!client) return null;

    const isAdminOrMentor = user?.isAdmin || user?.designation === 'Admin' || user?.designation === 'Manager' || user?.designation === 'Mentor';
    const [invoices, setInvoices] = useState<any[]>([]);
    const [profileTab, setProfileTab] = useState("overview");
    const [loadingInvoices, setLoadingInvoices] = useState(false);

    useEffect(() => {
        if (owner&&client?._id) {
            setLoadingInvoices(true);
            const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';
            axios.get(`${backendUrl}/api/invoices/all?client=${client._id}`)
                .then(res => {
                    setInvoices(res.data || []);
                })
                .catch(err => {
                    console.error("Error fetching client invoices:", err);
                })
                .finally(() => {
                    setLoadingInvoices(false);
                });
        }
    }, [client?._id,owner]);

    return (
        <div className="partner-overlay fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" aria-label={client.companyName} className="partner-profile bg-white w-full max-w-4xl max-h-[90vh] rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col border border-white/20 animate-in zoom-in-95 duration-200">
                {/* Modal Header */}
                <div className="flex items-center justify-between p-4 sm:p-8 border-b bg-gradient-to-r from-slate-50/50 to-blue-50/50">
                    <div className="flex items-center gap-4 sm:gap-6">
                        <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-3xl bg-white shadow-sm flex items-center justify-center border border-slate-100 overflow-hidden">
                            {client.logo ? (
                                <img
                                    src={getImageUrl(client.logo)}
                                    alt={client.companyName}
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <Building2 className="w-8 h-8 text-blue-600" />
                            )}
                        </div>
                        <div>
                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 leading-tight">
                                {client.companyName}
                            </h2>
                            <div className="flex items-center gap-2 mt-1.5">
                                <span className="px-2.5 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-black rounded-lg border border-blue-100 uppercase tracking-widest">
                                    {client.industry}
                                </span>
                                <span className="text-[10px] font-bold text-slate-400 font-mono">ID: {client._id?.substring(18)}</span>
                            </div>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close partner profile"
                        className="p-2 hover:bg-white rounded-2xl transition-all group shadow-sm sm:shadow-none border border-transparent hover:border-slate-100"
                    >
                        <X size={24} className="text-slate-400 group-hover:text-slate-600" />
                    </button>
                </div>

                <div className="partner-profile-summary">
                            {isAdminOrMentor && (
                                <section>
                                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        Commercials
                                    </h3>
                                    <div className="bg-emerald-50/30 rounded-3xl p-6 border border-emerald-100/50 space-y-4">
                                        <div>
                                            <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1.5">Payout model</p>
                                            <p className="text-sm font-black text-slate-800">{client.payoutOption}</p>
                                        </div>
                                        {(client.payoutOption === 'Agreement Percentage' || client.payoutOption === 'Both') && client.agreementPercentage && (
                                            <div>
                                                <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1.5">Agreement</p>
                                                <p className="text-sm font-black text-slate-800">{client.agreementPercentage}% Commission</p>
                                            </div>
                                        )}
                                        {(client.payoutOption === 'Flat Pay' || client.payoutOption === 'Both') && client.flatPayAmount && (
                                            <div>
                                                <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1.5">Flat Fee</p>
                                                <p className="text-sm font-black text-slate-800 font-mono">₹{Number(client.flatPayAmount).toLocaleString()}</p>
                                            </div>
                                        )}
                                    </div>
                                </section>
                            )}

                            <section>
                                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    Lead Ownership
                                </h3>
                                <div className="bg-slate-50 rounded-3xl p-6 border border-slate-100 flex items-center gap-4">
                                    <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center border border-slate-100 shadow-sm font-black text-slate-400">
                                        {client.bdExecutive?.charAt(0) || 'S'}
                                    </div>
                                    <div>
                                        <p className="text-xs font-black text-slate-900 tracking-tight">{client.bdExecutive || 'System Assigned'}</p>
                                        <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mt-0.5">BD Executive</p>
                                    </div>
                                </div>
                            </section>

                        </div>
                <div className="partner-profile-tabs" role="group" aria-label="Partner profile sections">
                    {[["overview", "Overview & Profile"], ["contacts", "Contacts & Sites"], ["billing", "Billing & Invoices"]].filter(([k])=>owner||k!=="billing").map(([key, label]) => (
                        <button type="button" key={key} aria-pressed={profileTab === key} onClick={() => setProfileTab(key)}>
                            {label}{key === "contacts" && <span>{client.pocs?.length || 0}</span>}{key === "billing" && <span>{invoices.length}</span>}
                        </button>
                    ))}
                </div>

                {/* Modal Body */}
                <div className="partner-profile-body flex-1 overflow-y-auto p-4 sm:p-10 custom-scrollbar" data-section={profileTab}>
                    <div className="partner-profile-sections">
                        {/* Left Column: Main Info */}
                        <div className="partner-profile-primary">
                            <section className="partner-content-overview">
                                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                    Company Profile
                                </h3>
                                <div className="bg-slate-50/50 rounded-3xl p-6 border border-slate-100">
                                    <p className="text-sm font-bold text-slate-600 leading-relaxed italic">
                                        "{client.companyInfo || 'No detailed company overview provided.'}"
                                    </p>

                                    <div className="mt-6 flex flex-wrap gap-4 pt-6 border-t border-slate-100">
                                        <div className="flex items-center gap-2">
                                            <Calendar className="w-4 h-4 text-slate-400" />
                                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Partner Since</span>
                                            <span className="text-xs font-bold text-slate-700">
                                                {client.createdAt ? new Date(client.createdAt).toLocaleDateString() : 'N/A'}
                                            </span>
                                        </div>
                                        {client.websiteUrl && (
                                            <a href={client.websiteUrl} target="_blank" rel="noopener" className="flex items-center gap-2 text-blue-600 hover:text-blue-700 transition-colors">
                                                <Globe size={14} />
                                                <span className="text-xs font-bold">Website</span>
                                            </a>
                                        )}
                                        {client.linkedinUrl && (
                                            <a href={client.linkedinUrl} target="_blank" rel="noopener" className="flex items-center gap-2 text-[#0077b5] hover:opacity-80 transition-opacity">
                                                <Linkedin size={14} />
                                                <span className="text-xs font-bold">LinkedIn</span>
                                            </a>
                                        )}
                                    </div>
                                </div>
                            </section>

                            <section className="partner-content-contacts">
                                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                                    Points of Contact ({client.pocs?.length || 0})
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    {client.pocs?.map((poc, idx) => (
                                        <div key={idx} className="group bg-white p-5 rounded-3xl border border-slate-100 hover:border-indigo-200 transition-all hover:shadow-xl hover:shadow-indigo-500/5">
                                            <div className="flex items-center gap-3 mb-4">
                                                <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center font-black text-sm group-hover:bg-indigo-600 group-hover:text-white transition-all">
                                                    {poc.name.charAt(0)}
                                                </div>
                                                <span className="font-black text-slate-800 text-sm tracking-tight">{poc.name}</span>
                                            </div>
                                            <div className="space-y-2">
                                                <a href={`mailto:${poc.email}`} className="flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors truncate">
                                                    <Mail size={12} /> {poc.email}
                                                </a>
                                                <a href={`tel:${poc.phone}`} className="flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors">
                                                    <Phone size={12} /> {poc.phone}
                                                </a>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            {/* Invoices History List */}
                            <section className="partner-content-invoices">
                                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                                    Invoices history ({invoices.length})
                                </h3>
                                {loadingInvoices ? (
                                    <div className="flex items-center gap-2 text-xs font-bold text-slate-400 p-4">
                                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                                        Loading invoices...
                                    </div>
                                ) : invoices.length === 0 ? (
                                    <div className="bg-slate-50/50 p-6 rounded-3xl border border-slate-100 text-center text-xs font-bold text-slate-400">
                                        No invoices recorded for this client.
                                    </div>
                                ) : (
                                    <div className="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
                                        <div className="overflow-x-auto max-h-[300px] custom-scrollbar">
                                            <table className="w-full text-left border-collapse text-xs">
                                                <thead>
                                                    <tr className="bg-slate-50/80 border-b border-slate-100">
                                                        <th className="px-4 py-3 font-black text-slate-400 uppercase tracking-wider">Invoice No.</th>
                                                        <th className="px-4 py-3 font-black text-slate-400 uppercase tracking-wider">Date</th>
                                                        <th className="px-4 py-3 font-black text-slate-400 uppercase tracking-wider">Amount</th>
                                                        <th className="px-4 py-3 font-black text-slate-400 uppercase tracking-wider">Payout Method</th>
                                                        <th className="px-4 py-3 font-black text-slate-400 uppercase tracking-wider">Status</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-50 text-slate-700">
                                                    {invoices.map((inv) => {
                                                        const totalAmt = inv.candidates?.reduce((sum: number, c: any) => sum + (c.amount || 0), 0) || 0;
                                                        return (
                                                            <tr key={inv._id} className="hover:bg-slate-50/50 transition-colors">
                                                                <td className="px-4 py-3 font-bold text-slate-800">{inv.invoiceNumber}</td>
                                                                <td className="px-4 py-3 text-slate-500">{inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString() : new Date(inv.createdAt).toLocaleDateString()}</td>
                                                                <td className="px-4 py-3 font-black">₹{totalAmt.toLocaleString()}</td>
                                                                <td className="px-4 py-3">
                                                                    <div className="flex flex-col gap-0.5">
                                                                        <span className="font-bold text-[10px] text-slate-600">{inv.payoutOption || 'Agreement Percentage'}</span>
                                                                        {(inv.payoutOption === 'Agreement Percentage' || inv.payoutOption === 'Both' || !inv.payoutOption) && inv.agreementPercentage && <span className="text-[9px] text-slate-400">{inv.agreementPercentage}%</span>}
                                                                        {(inv.payoutOption === 'Flat Pay' || inv.payoutOption === 'Both') && inv.flatPayAmount && <span className="text-[9px] text-emerald-600 font-bold">Flat: ₹{Number(inv.flatPayAmount).toLocaleString()}</span>}
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-3">
                                                                    <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                                                                        inv.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' :
                                                                        inv.status === 'Overdue' ? 'bg-red-100 text-red-700' :
                                                                        'bg-amber-100 text-amber-700'
                                                                    }`}>
                                                                        {inv.status}
                                                                    </span>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </section>
                        </div>

                        {/* Right Column: Meta & Logistics */}
                        <div className="partner-profile-billing">
                            {owner && (
                                <section className="space-y-6">
                                    {/* Primary Billing Details */}

                            {(client.address || client.state || client.gstNumber) && (
                                        <div className="bg-slate-50 rounded-3xl p-6 border border-slate-100 space-y-4">
                                            <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-200/50 pb-2">Primary Billing Location</h4>
                                            {client.address && (
                                                <div>
                                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Address</p>
                                                    <p className="text-xs font-bold text-slate-700 leading-snug">{client.address}</p>
                                                </div>
                                            )}
                                            <div className="grid grid-cols-2 gap-2">
                                                {client.state && (
                                                    <div>
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">State</p>
                                                        <p className="text-xs font-bold text-slate-700">{client.state}</p>
                                                    </div>
                                                )}
                                                {client.gstNumber && (
                                                    <div>
                                                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">GSTIN</p>
                                                        <p className="text-xs font-bold text-slate-700 font-mono">{client.gstNumber}</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Additional Billing Sites */}
                                    <div>
                                        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                            <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                            Additional Sites ({client.billingDetails?.filter(d => d.address && d.address.trim() !== '').length || 0})
                                        </h3>
                                        <div className="space-y-3">
                                            {client.billingDetails?.filter(d => d.address && d.address.trim() !== '').map((detail, idx) => (
                                                <div key={idx} className="bg-white p-4 rounded-2xl border border-slate-100 space-y-2">
                                                    <div>
                                                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Address</p>
                                                        <p className="text-xs font-bold text-slate-700 leading-snug">{detail.address}</p>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-50">
                                                        <div>
                                                            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">State</p>
                                                            <p className="text-xs font-bold text-slate-600">{detail.state || "N/A"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">GSTIN</p>
                                                            <p className="text-xs font-bold text-slate-600 font-mono">{detail.gstNumber || "N/A"}</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </section>
                            )}
                        </div>
                    </div>
                </div>

                {/* Modal Footer */}
                <div className="p-6 sm:p-8 border-t bg-slate-50/50 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-4">
                    <button
                        onClick={onClose}
                        className="px-8 py-3 bg-white border border-slate-200 text-slate-700 rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-slate-100 transition-all text-center"
                    >
                        Close Portal
                    </button>
                </div>
            </div>
        </div>
    );
};

export const ClientsManager = ({ initialFormOpen = false }: { initialFormOpen?: boolean }) => {
    const { user } = useAuth();
    const {
        paginatedClients,
        pagination,
        fetchPaginatedClients,
        loading,
        // fetchClients, // Keep for backward compatibility or refresh after edit/delete
        deleteClient, // Assuming deleteClient is available from context
        bdExecutives,
        fetchBDExecutives,
        updateClient
    } = useClientsContext();

    const [columns, setColumns] = useState<2 | 3>(2);
    const [showForm, setShowForm] = useState(initialFormOpen);
    const [searchTerm, setSearchTerm] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [selectedBDExecutive, setSelectedBDExecutive] = useState('');
    const [selectedClient, setSelectedClient] = useState<Client | null>(null);
    const [selectedClientForDetails, setSelectedClientForDetails] = useState<Client | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const limit = 10;

    // Fetch paginated clients on change
    useEffect(() => {
        const timer = setTimeout(() => {
            fetchPaginatedClients(currentPage, limit, searchTerm, startDate, endDate, selectedBDExecutive);
        }, 300);
        return () => clearTimeout(timer);
    }, [currentPage, searchTerm, startDate, endDate, selectedBDExecutive]);

    // Reset to page 1 on search or filter change
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, startDate, endDate, selectedBDExecutive]);

    // Initial load
    useEffect(() => {
        if (initialFormOpen) setShowForm(true);
        fetchBDExecutives();
    }, [initialFormOpen]);

    const handleEdit = (client: Client) => {
        setSelectedClient(client);
        setShowForm(true);
    };

    const handleDelete = async (clientId: string) => {
        if (window.confirm('Are you sure you want to delete this client?')) {
            await deleteClient(clientId);
            // Refresh current page
            fetchPaginatedClients(currentPage, limit, searchTerm, startDate, endDate, selectedBDExecutive);
        }
    };

    // We now use `paginatedClients` directly

    const handleClientUpdate = async (updatedClient: Client) => {
        if (updatedClient._id) {
            const result = await updateClient(updatedClient._id, updatedClient);
            if (result) {
                setSelectedClientForDetails(result);
                // Refresh list to show updated data if necessary (though details are updated immediately in modal)
                fetchPaginatedClients(currentPage, limit, searchTerm, startDate, endDate, selectedBDExecutive);
            }
        }
    };

    if (loading && paginatedClients.length === 0) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            </div>
        );
    }

    return (
        <div className="partners-directory space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h2 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">Partners directory</h2>
                    <p className="text-xs sm:text-sm font-bold text-slate-400 uppercase tracking-widest mt-1">Manage your client companies and contacts</p>
                </div>
                <button
                    onClick={() => {
                        setSelectedClient(null);
                        setShowForm(true);
                    }}
                    className="w-full sm:w-auto flex items-center justify-center space-x-2 px-6 py-3 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-500/20 active:scale-95"
                >
                    <Plus className="w-5 h-5" />
                    <span className="text-sm">Add New Client</span>
                </button>
            </div>

            {/* Search and Filters */}
            <div className="partner-filters bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-slate-100 flex flex-col gap-4">
                <div className="partner-filter-fields grid gap-3 w-full">
                    <div className="relative">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                        <input
                            type="text"
                            placeholder="Quick search..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-10 pr-4 py-3 bg-slate-50/50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm font-bold text-slate-700"
                        />
                    </div>

                    <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50/50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm font-bold text-slate-600"
                    />

                    <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50/50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm font-bold text-slate-600"
                    />

                    <select
                        value={selectedBDExecutive}
                        onChange={(e) => setSelectedBDExecutive(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50/50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all text-sm font-bold text-slate-600 appearance-none bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20fill%3D%22none%22%20viewBox%3D%220%200%2020%2020%22%3E%3Cpath%20stroke%3D%22%236b7280%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20stroke-width%3D%221.5%22%20d%3D%22m6%208%204%204%204-4%22%2F%3E%3C%2Fsvg%3E')] bg-[length:1.25rem_1.25rem] bg-[right_0.75rem_center] bg-no-repeat"
                    >
                        <option value="">All BD Executives</option>
                        {bdExecutives.map((exec) => (
                            <option key={exec._id} value={exec.name}>
                                {exec.name}
                            </option>
                        ))}
                    </select>
                </div>

            </div>

            <div className="partner-display-switch">
                <div><Users size={17} /><strong>{pagination?.totalClients || 0} Total Partners Found</strong><span>{columns === 2 ? "2-Column Dual-Track Active" : "Card Grid Active"}</span></div>
                <div role="group" aria-label="Display view">
                    <span>Display View:</span>
                    <button type="button" aria-pressed={columns === 2} onClick={() => setColumns(2)}><Columns2 size={15} /> 2 Columns</button>
                    <button type="button" aria-pressed={columns === 3} onClick={() => setColumns(3)}><LayoutGrid size={15} /> Card Grid (3 Col)</button>
                </div>
            </div>

            {loading ? <div className="partner-empty" role="status">Loading directory...</div> : paginatedClients.length === 0 ? (
                <div className="partner-empty"><Building2 size={30} /><h3>No matching partners</h3><p>Try adjusting your filters or add a new client.</p></div>
            ) : (
                <div className="partner-directory-grid" data-columns={columns}>
                    {paginatedClients.map(client => (
                        <article className="partner-directory-card" key={client._id}>
                            <div className="partner-directory-card-top">
                                <span className="partner-card-logo">{client.logo ? <img src={getImageUrl(client.logo)} alt="" /> : client.companyName?.slice(0, 2).toUpperCase()}</span>
                                <div className="partner-card-identity">
                                    <h3><button type="button" className="partner-name-link" onClick={() => setSelectedClientForDetails(client)}>{client.companyName}</button></h3>
                                    <p>Industry: <span>{client.industry || "Unassigned"}</span></p>
                                </div>
                                <select
                                    aria-label={`Status for ${client.companyName}`}
                                    data-active={client.active !== false}
                                    value={client.active !== false ? "active" : "inactive"}
                                    onChange={async event => {
                                        await updateClient(client._id!, { ...client, active: event.target.value === "active" });
                                        fetchPaginatedClients(currentPage, limit, searchTerm, startDate, endDate, selectedBDExecutive);
                                    }}
                                >
                                    <option value="active">Active</option><option value="inactive">Inactive</option>
                                </select>
                            </div>
                            <div className="partner-directory-card-bottom">
                                <dl><div><dt>Agreement:</dt><dd>{client.agreementPercentage ? `${client.agreementPercentage}%` : "—"}</dd></div><div><dt>BD Lead:</dt><dd>{client.bdExecutive || "—"}</dd></div></dl>
                                <div className="partner-card-actions">
                                    <button type="button" title="View" aria-label={`View ${client.companyName}`} onClick={() => setSelectedClientForDetails(client)}><Eye size={17} /></button>
                                    <button type="button" title="Edit" aria-label={`Edit ${client.companyName}`} onClick={() => handleEdit(client)}><Pencil size={17} /></button>
                                    <button type="button" title="Delete" aria-label={`Delete ${client.companyName}`} onClick={() => handleDelete(client._id!)}><Trash2 size={17} /></button>
                                </div>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {/* Pagination Controls */}
            {
                paginatedClients.length > 0 && (
                    <div className="partner-pagination p-4 flex items-center justify-between bg-white rounded-xl border border-gray-200">
                        <div className="text-sm text-slate-500">
                            Showing {((currentPage - 1) * limit) + 1} to {Math.min(currentPage * limit, pagination?.totalClients || 0)} of {pagination?.totalClients || 0} clients
                        </div>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="px-3 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
                            >
                                Previous
                            </button>
                            <span className="px-3 py-1 bg-slate-100 rounded">
                                Page {currentPage} of {pagination?.totalPages || 1}
                            </span>
                            <button
                                onClick={() => setCurrentPage(p => Math.min(pagination?.totalPages || 1, p + 1))}
                                disabled={currentPage === (pagination?.totalPages || 1)}
                                className="px-3 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
                            >
                                Next
                            </button>
                        </div>
                    </div>
                )
            }

            {/* Client Form Modal */}
            {showForm && (
                <ClientForm
                    onClose={() => setShowForm(false)}
                    onSuccess={() => {
                        fetchPaginatedClients(currentPage, limit, searchTerm, startDate, endDate, selectedBDExecutive);
                        setShowForm(false);
                    }}
                    initialData={selectedClient}
                />
            )}

            {/* Detail View Modal */}
            {selectedClientForDetails && (
                <ClientDetailsModal
                    client={selectedClientForDetails}
                    onClose={() => setSelectedClientForDetails(null)}
                    user={user}
                    onUpdate={handleClientUpdate}
                />
            )}
        </div >
    );
};

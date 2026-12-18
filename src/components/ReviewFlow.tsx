import React, { useState } from 'react';

interface ReviewLink {
    id: string;
    slug: string;
    businessName: string;
    gmbReviewLink: string;
}

interface Props {
    link: ReviewLink;
}

export default function ReviewFlow({ link }: Props) {
    const [rating, setRating] = useState<number | null>(null);
    const [step, setStep] = useState<'rating' | 'feedback' | 'thanks'>('rating');
    const [formData, setFormData] = useState({ name: '', email: '', comment: '' });
    const [loading, setLoading] = useState(false);

    const handleRatingClick = (selectedRating: number) => {
        setRating(selectedRating);
        if (selectedRating === 5) {
            window.location.href = link.gmbReviewLink;
        } else {
            setStep('feedback');
        }
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);

        const formDataToSend = new FormData();
        formDataToSend.append('Source', link.businessName);
        formDataToSend.append('rating', rating?.toString() || '');
        formDataToSend.append('Name', formData.name);
        formDataToSend.append('Email', formData.email);
        formDataToSend.append('Message', formData.comment);

        try {
            // Fire and forget submission to Google Script
            fetch('https://script.google.com/macros/s/AKfycbwfh8qn32XU9rCaSb-JHkbXwipgHMEMfOydnhc0fA0vnloyIuz_0OPpHZy1LZP1RKHMAA/exec', {
                method: 'POST',
                mode: 'no-cors',
                body: formDataToSend
            });

            // Also save to internal API (optional, but good for backup)
            fetch('/api/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    linkId: link.id,
                    rating,
                    ...formData,
                }),
            }).catch(() => { }); // Ignore internal API errors

            // Show thanks immediately
            setTimeout(() => {
                setStep('thanks');
            }, 500);
        } catch (error) {
            console.error('Failed to submit feedback:', error);
            // Even if it fails, we show thanks to keep the flow smooth
            setStep('thanks');
        } finally {
            setLoading(false);
        }
    };

    if (step === 'thanks') {
        return (
            <div className="py-4">
                <div className="mb-6 flex justify-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                        <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                    </div>
                </div>
                <h2 className="mb-2 text-2xl font-semibold text-ink">Thank You!</h2>
                <p className="text-muted">We appreciate your honest feedback. It helps us improve our service.</p>
                <button
                    onClick={() => setStep('rating')}
                    className="mt-6 inline-flex min-h-10 items-center justify-center rounded-full bg-field px-5 text-sm font-semibold text-ink shadow-ctl ring-1 ring-inset ring-line transition-colors hover:bg-white"
                >
                    Go Back
                </button>
            </div>
        );
    }

    if (step === 'feedback') {
        return (
            <div className="text-left">
                <h2 className="mb-1.5 text-xl font-semibold text-ink sm:text-2xl">How can we improve?</h2>
                <p className="mb-6 text-sm text-muted">Please let us know about your experience so we can fix it.</p>

                <form onSubmit={handleFormSubmit} className="space-y-4">
                    <div>
                        <label className="mb-1.5 block text-[13px] font-semibold text-ink">Your Name</label>
                        <input
                            required
                            type="text"
                            placeholder="John Doe"
                            className="w-full rounded-xl border-0 bg-field px-4 py-3 text-base text-ink placeholder-faint shadow-ctl outline-none ring-1 ring-inset ring-line-strong transition-shadow duration-150 focus:bg-white focus:shadow-focus focus:ring-primary"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        />
                    </div>
                    <div>
                        <label className="mb-1.5 block text-[13px] font-semibold text-ink">Your Email</label>
                        <input
                            required
                            type="email"
                            placeholder="john@example.com"
                            className="w-full rounded-xl border-0 bg-field px-4 py-3 text-base text-ink placeholder-faint shadow-ctl outline-none ring-1 ring-inset ring-line-strong transition-shadow duration-150 focus:bg-white focus:shadow-focus focus:ring-primary"
                            value={formData.email}
                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        />
                    </div>
                    <div>
                        <label className="mb-1.5 block text-[13px] font-semibold text-ink">Comments</label>
                        <textarea
                            required
                            rows={3}
                            placeholder="Tell us what went wrong..."
                            className="w-full rounded-xl border-0 bg-field px-4 py-3 text-base text-ink placeholder-faint shadow-ctl outline-none ring-1 ring-inset ring-line-strong transition-shadow duration-150 focus:bg-white focus:shadow-focus focus:ring-primary resize-none"
                            value={formData.comment}
                            onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
                        />
                    </div>
                    <div className="pt-2">
                        <button
                            disabled={loading}
                            type="submit"
                            className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#FAB005] px-5 text-[15px] font-semibold text-slate-900 shadow-[0_6px_16px_-6px_rgba(250,176,5,0.7)] transition-colors hover:bg-[#e6a200] active:scale-[0.99] disabled:opacity-50"
                        >
                            {loading ? 'Submitting...' : 'Submit Feedback'}
                        </button>
                    </div>
                </form>

                <button
                    onClick={() => setStep('rating')}
                    className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold text-muted transition-colors hover:bg-seg hover:text-ink"
                >
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M15 19l-7-7 7-7" />
                    </svg>
                    Change Rating
                </button>
            </div>
        );
    }

    return (
        <div>
            <p className="mx-auto mb-8 max-w-[280px] text-base leading-relaxed text-body sm:text-[17px]">
                We value your feedback! Rate your experience with us.
            </p>

            {/* Star Rating Row */}
            <div className="mb-8 flex justify-center gap-2 sm:gap-3">
                {[1, 2, 3, 4, 5].map((s) => (
                    <button
                        key={s}
                        onClick={() => handleRatingClick(s)}
                        aria-label={`${s} star${s === 1 ? "" : "s"}`}
                        className="group flex flex-col items-center gap-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                        <div className="relative">
                            <div className="absolute -inset-2 rounded-full bg-[#FAB005]/20 scale-0 group-hover:scale-100 transition-transform duration-300 blur-md"></div>
                            <svg
                                className={`relative h-11 w-11 sm:h-14 sm:w-14 transition-all duration-300 group-hover:scale-110 group-hover:-translate-y-1 group-active:scale-95 ${rating && s <= rating ? "text-[#FAB005]" : "text-[#FAB005]/60"
                                    } group-hover:text-[#FAB005]`}
                                fill="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                            </svg>
                        </div>
                    </button>
                ))}
            </div>
        </div>
    );
}

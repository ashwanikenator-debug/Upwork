# Historical imports — source-only notes

The public source includes normalizers, bounded import logic and tests. It excludes the original operational report, named-team financial figures, collected snapshots and customer records.

Keep import inputs, normalized outputs and account evidence in private storage outside the repository. Review the existing normalizer/store scripts and use synthetic fixtures for tests; never commit actual proposal, contract, wallet, message or profile exports.

The existing code distinguishes proposal activity, direct enquiries and financial coverage. Unknown or incomplete source data must remain labelled as such. A source publication does not run imports, change assignments or authorize any remote account write.

# Movement resources for Revive

The live tracker uses the device camera. Participants in the datasets below do not appear in patient records or dashboard totals.

| Resource | Available material | Use in Revive |
| --- | --- | --- |
| [IntelliRehabDS](https://zenodo.org/records/4610859) · [authors’ data paper](https://www.mdpi.com/2306-5729/6/5/46) | Rehabilitation exercise skeleton sequences from patients and healthy participants, with execution labels. The collection is released under CC BY 4.0. | Offline counter evaluation. Map matching exercise definitions and joint coordinates, separate participants between training and evaluation, and credit the dataset and any transformations. |
| [UI-PRMD, University of Idaho](https://www.idahofallshighered.org/vakanski/ui-prmd.html) | Joint positions and angles for ten movements from ten healthy participants. Repetitions are segmented and the dataset is available under ODC PDDL 1.0. | Standing shoulder abduction is a candidate for testing the shoulder-raise counter. Compare repetition boundaries after mapping landmarks. Camera-estimated angles need separate validation on phones. |
| [Codman exercise animation, University of Cádiz](https://commons.wikimedia.org/wiki/File:EJERCICIO_DE_CODMAN.ogv) | Shoulder pendulum animation by Aurora Díaz Guerra with physiotherapist Rocío Japón Cabello. CC BY-SA 3.0. | Linked from the therapist's exercise assignment screen. A packaged adaptation would require attribution, a license link, identification of changes and compatible licensing. The current shoulder-raise counter tracks a different movement. |
| [Oxford University Hospitals exercise videos](https://www.ouh.nhs.uk/physiotherapy/outpatients/videos/) | Clinician-led upper limb, lower limb and trunk demonstrations for exercises taught by qualified physiotherapists. | Linked from the same screen for therapist review. Distribution in the APK would require a separate reuse-rights check. |

The therapist selects the exercise, repetition target and instructions. No dataset generates prescriptions. For a future camera study, capture consented, clinician-counted phone repetitions from the intended users, report missed and extra repetitions per movement, and evaluate unfamiliar participants and camera positions.
